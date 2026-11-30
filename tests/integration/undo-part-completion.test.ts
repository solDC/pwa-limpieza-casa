import type pg from 'pg'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { asUser, connect, createUser, deleteUsers } from './helpers/database'

// US-44 · Deshacer una parte marcada como hecha (#63): la función undo_part_completion, con
// sus reglas de seguridad. Las fechas, relativas a hoy en Madrid (como la base de datos).

let db: pg.Client
let ana: string
let bruno: string

beforeAll(async () => {
  db = connect()
  await db.connect()
  ana = await createUser(db)
  bruno = await createUser(db)
})

afterAll(async () => {
  await deleteUsers(db, [ana, bruno])
  await db.end()
})

type Query = (sql: string, params?: unknown[]) => Promise<pg.QueryResult>

/** «Superficies» (Cocina 50 %, Salón 25 %, Dormitorio 25 %) del hogar del usuario. */
async function surfacesOf(userId: string) {
  const { rows } = await db.query(
    `select t.household_id as household, t.id as task,
            (select jsonb_object_agg(p.name, p.id) from public.task_parts p where p.task_id = t.id) as parts
     from public.tasks t
     join public.household_members m on m.household_id = t.household_id
     where m.user_id = $1 and t.name = 'Superficies'`,
    [userId],
  )
  return rows[0] as { household: string; task: string; parts: Record<string, string> }
}

/** La vuelta de fin de semana de esta semana (del sábado al viernes), más `weeks` semanas. */
async function weekend(weeks = 0) {
  const { rows } = await db.query(
    `select to_char(d - ((extract(dow from d)::int + 1) % 7) + 7 * $1::int, 'YYYY-MM-DD') as starts_on,
            to_char(d - ((extract(dow from d)::int + 1) % 7) + 6 + 7 * $1::int, 'YYYY-MM-DD') as due_by
     from (select (now() at time zone 'Europe/Madrid')::date as d) as madrid`,
    [weeks],
  )
  return rows[0] as { starts_on: string; due_by: string }
}

const markPart = (query: Query, household: string, task: string, part: string, round: { starts_on: string; due_by: string }) =>
  query(
    'insert into public.task_part_completions (household_id, task_id, part_id, starts_on, due_by) values ($1, $2, $3, $4, $5)',
    [household, task, part, round.starts_on, round.due_by],
  )

const undo = (query: Query, task: string, part: string, startsOn: string | null) =>
  query('select public.undo_part_completion($1, $2, $3)', [task, part, startsOn])

const doneParts = async (query: Query, task: string) =>
  (await query('select part_id from public.task_part_completions where task_id = $1', [task])).rows.map(
    (row) => row.part_id as string,
  )

describe('US-44 · deshacer una parte marcada como hecha', () => {
  it('deshago una parte hecha de la vuelta en curso: vuelve a estar sin hacer, y las demás siguen hechas', async () => {
    const { household, task, parts } = await surfacesOf(ana)
    const round = await weekend()
    const left = await asUser(db, ana, async (query) => {
      await markPart(query, household, task, parts['Cocina'], round)
      await markPart(query, household, task, parts['Salón'], round)
      await undo(query, task, parts['Cocina'], round.starts_on)
      return doneParts(query, task)
    })
    expect(left).toEqual([parts['Salón']])
  })

  it('en una puntual, en su vuelta sin fecha', async () => {
    const left = await asUser(db, ana, async (query) => {
      const { rows } = await query(
        `select public.create_task(household_id, 'Horno', 'one_off', null, null, '{Puerta,Bandejas}', '{50,50}') as id
         from public.household_members limit 1`,
      )
      const task: string = rows[0].id
      const { rows: partRows } = await query('select id, household_id from public.task_parts where task_id = $1 order by position', [task])
      await query(
        'insert into public.task_part_completions (household_id, task_id, part_id, starts_on, due_by) values ($1, $2, $3, null, null)',
        [partRows[0].household_id, task, partRows[0].id],
      )
      await undo(query, task, partRows[0].id, null)
      return doneParts(query, task)
    })
    expect(left).toEqual([])
  })

  it('no en una tarea cancelada (22023)', async () => {
    await expect(
      asUser(db, ana, async (query) => {
        const { rows } = await query(
          `select public.create_task(household_id, 'Horno', 'one_off', null, null, '{Puerta,Bandejas}', '{50,50}') as id
           from public.household_members limit 1`,
        )
        const task: string = rows[0].id
        const { rows: partRows } = await query('select id, household_id from public.task_parts where task_id = $1 order by position', [task])
        await query(
          'insert into public.task_part_completions (household_id, task_id, part_id, starts_on, due_by) values ($1, $2, $3, null, null)',
          [partRows[0].household_id, task, partRows[0].id],
        )
        await query('select public.cancel_task($1)', [task])
        await undo(query, task, partRows[0].id, null)
      }),
    ).rejects.toMatchObject({ code: '22023' })
  })

  it('en una de cada N días, en su vuelta sin plazo', async () => {
    const left = await asUser(db, ana, async (query) => {
      const { rows } = await query(
        `select public.create_task(household_id, 'Horno', 'interval', 7, null, '{Puerta,Bandejas}', '{50,50}') as id
         from public.household_members limit 1`,
      )
      const task: string = rows[0].id
      const { rows: partRows } = await query('select id, household_id, (select created_on from public.tasks where id = $1) as created_on from public.task_parts where task_id = $1 order by position', [task])
      await query(
        'insert into public.task_part_completions (household_id, task_id, part_id, starts_on, due_by) values ($1, $2, $3, $4, null)',
        [partRows[0].household_id, task, partRows[0].id, partRows[0].created_on],
      )
      await undo(query, task, partRows[0].id, partRows[0].created_on)
      return doneParts(query, task)
    })
    expect(left).toEqual([])
  })

  it('no una parte quitada de la tarea (US-51), ni en una puntual ya hecha', async () => {
    const { household, task, parts } = await surfacesOf(ana)
    const round = await weekend()
    // Quitada: la parte hecha se queda (cuenta para el histórico), pero ya no se deshace.
    await expect(
      asUser(db, ana, async (query) => {
        await markPart(query, household, task, parts['Cocina'], round)
        await query('reset role')
        await query('update public.task_parts set archived_on = (now() at time zone \'Europe/Madrid\')::date where id = $1', [parts['Cocina']])
        await query('set local role authenticated')
        await undo(query, task, parts['Cocina'], round.starts_on)
      }),
    ).rejects.toMatchObject({ code: '22023' })
    // Puntual ya hecha: su vuelta (sin fecha) está terminada.
    await expect(
      asUser(db, ana, async (query) => {
        const { rows } = await query(
          `select public.create_task(household_id, 'Horno', 'one_off', null, null, '{Puerta,Bandejas}', '{50,50}') as id
           from public.household_members limit 1`,
        )
        const oneOff: string = rows[0].id
        const { rows: partRows } = await query('select id, household_id from public.task_parts where task_id = $1 order by position', [oneOff])
        for (const part of partRows) {
          await query(
            'insert into public.task_part_completions (household_id, task_id, part_id, starts_on, due_by) values ($1, $2, $3, null, null)',
            [part.household_id, oneOff, part.id],
          )
        }
        await undo(query, oneOff, partRows[0].id, null)
      }),
    ).rejects.toMatchObject({ code: '22023' })
  })

  it('no en una vuelta completada (se deshace entera, US-43), ni en una pasada, ni una parte que no está hecha', async () => {
    const { household, task, parts } = await surfacesOf(ana)
    const round = await weekend()
    const past = await weekend(-2)
    // Completada: con las tres partes, la base de datos apunta la vuelta.
    await expect(
      asUser(db, ana, async (query) => {
        for (const part of Object.values(parts)) await markPart(query, household, task, part, round)
        await undo(query, task, parts['Cocina'], round.starts_on)
      }),
    ).rejects.toMatchObject({ code: '22023' })
    // Pasada: su plazo ya ha acabado.
    await expect(
      asUser(db, ana, async (query) => {
        await query('reset role')
        await query(
          `insert into public.task_part_completions (household_id, task_id, part_id, starts_on, due_by, completed_on)
           values ($1, $2, $3, $4, $5, $4)`,
          [household, task, parts['Cocina'], past.starts_on, past.due_by],
        )
        await query('set local role authenticated')
        await undo(query, task, parts['Cocina'], past.starts_on)
      }),
    ).rejects.toMatchObject({ code: '22023' })
    // Sin hacer.
    await expect(
      asUser(db, ana, async (query) => undo(query, task, parts['Salón'], round.starts_on)),
    ).rejects.toMatchObject({ code: '22023' })
  })
})

describe('US-44 · seguridad', () => {
  it('nadie deshace una parte de otro hogar: la de Ana sigue hecha', async () => {
    const { household, task, parts } = await surfacesOf(ana)
    const round = await weekend()
    // Hecha de verdad (confirmada), no dentro de la transacción de Ana, que se deshace al terminar.
    await db.query(
      'insert into public.task_part_completions (household_id, task_id, part_id, starts_on, due_by) values ($1, $2, $3, $4, $5)',
      [household, task, parts['Cocina'], round.starts_on, round.due_by],
    )
    try {
      await expect(
        asUser(db, bruno, (query) => undo(query, task, parts['Cocina'], round.starts_on)),
      ).rejects.toMatchObject({ code: '42501' })
      await expect(
        asUser(db, null, (query) => undo(query, task, parts['Cocina'], round.starts_on)),
      ).rejects.toMatchObject({ code: '42501' })
      const { rows } = await db.query('select part_id from public.task_part_completions where task_id = $1', [task])
      expect(rows.map((row) => row.part_id)).toEqual([parts['Cocina']])
    } finally {
      await db.query('delete from public.task_part_completions where task_id = $1', [task])
    }
  })

  it('la app no puede borrar partes hechas directamente en la tabla', async () => {
    const { household, task, parts } = await surfacesOf(ana)
    const round = await weekend()
    await expect(
      asUser(db, ana, async (query) => {
        await markPart(query, household, task, parts['Cocina'], round)
        await query('delete from public.task_part_completions where task_id = $1', [task])
      }),
    ).rejects.toMatchObject({ message: expect.stringContaining('permission denied') })
  })
})
