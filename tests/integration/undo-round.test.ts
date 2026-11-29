import type pg from 'pg'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { asUser, connect, createUser, deleteUsers } from './helpers/database'

// US-43 · Deshacer una tarea marcada como hecha (#62): la función undo_round, con sus reglas
// de seguridad. Las fechas, relativas a hoy en Madrid (como la base de datos).

let db: pg.Client
let ana: string
let bruno: string
let anaHousehold: string

beforeAll(async () => {
  db = connect()
  await db.connect()
  ana = await createUser(db)
  bruno = await createUser(db)
  const { rows } = await db.query('select household_id from public.household_members where user_id = $1', [ana])
  anaHousehold = rows[0].household_id
})

afterAll(async () => {
  await deleteUsers(db, [ana, bruno])
  await db.end()
})

type Query = (sql: string, params?: unknown[]) => Promise<pg.QueryResult>

async function taskId(query: Query, name: string): Promise<string> {
  const { rows } = await query('select id from public.tasks where household_id = $1 and name = $2', [anaHousehold, name])
  return rows[0].id
}

/** Hoy en Madrid más `days` días, en 'YYYY-MM-DD'. */
async function day(days = 0): Promise<string> {
  const { rows } = await db.query(
    `select to_char((now() at time zone 'Europe/Madrid')::date + $1::int, 'YYYY-MM-DD') as day`,
    [days],
  )
  return rows[0].day
}

/** Como administrador, dentro de asUser: lo que la app no puede hacer (fechas pasadas). */
async function asAdmin(query: Query, sql: string, params: unknown[]) {
  await query('reset role')
  await query(sql, params)
  await query('set local role authenticated')
}

const undo = (query: Query, id: string, startsOn: string | null) =>
  query('select public.undo_round($1, $2)', [id, startsOn])

const roundsOf = async (query: Query, id: string) =>
  (await query(`select to_char(starts_on, 'YYYY-MM-DD') as starts_on from public.task_rounds where task_id = $1 order by completed_on`, [id])).rows.map(
    (row) => row.starts_on as string | null,
  )

describe('US-43 · deshacer una tarea marcada como hecha', () => {
  it('deshago la última vuelta completada: deja de estar completada, y las anteriores siguen', async () => {
    const [tenDaysAgo, today] = [await day(-10), await day()]
    const left = await asUser(db, ana, async (query) => {
      const id = await taskId(query, 'Baño')
      await asAdmin(query, 'insert into public.task_rounds (household_id, task_id, starts_on, completed_on) values ($1, $2, $3, $3)', [anaHousehold, id, tenDaysAgo])
      await query('insert into public.task_rounds (household_id, task_id, starts_on) values ($1, $2, $3)', [anaHousehold, id, today])
      await undo(query, id, today)
      return roundsOf(query, id)
    })
    expect(left).toEqual([tenDaysAgo])
  })

  it('en una puntual, su vuelta sin fecha: vuelve a estar por hacer', async () => {
    const left = await asUser(db, ana, async (query) => {
      const id = await taskId(query, 'Cepillar suelo')
      await query('insert into public.task_rounds (household_id, task_id) values ($1, $2)', [anaHousehold, id])
      await undo(query, id, null)
      return roundsOf(query, id)
    })
    expect(left).toEqual([])
  })

  it('en una tarea con partes, quedan sin hacer las marcadas el día en que se terminó; las de días anteriores siguen hechas', async () => {
    const left = await asUser(db, ana, async (query) => {
      const id = await taskId(query, 'Superficies')
      await asAdmin(query, `update public.tasks set frequency = 'interval', interval_days = 7, created_on = created_on - 5 where id = $1`, [id])
      const { rows: parts } = await query('select id from public.task_parts where task_id = $1 order by position', [id])
      const startsOn = await day(-5)
      // Cocina, hace dos días; Salón y Dormitorio, hoy: la vuelta se completa hoy.
      await asAdmin(
        query,
        `insert into public.task_part_completions (household_id, task_id, part_id, starts_on, due_by, completed_on)
         values ($1, $2, $3, $4, null, (now() at time zone 'Europe/Madrid')::date - 2)`,
        [anaHousehold, id, parts[0].id, startsOn],
      )
      for (const part of parts.slice(1)) {
        await query(
          'insert into public.task_part_completions (household_id, task_id, part_id, starts_on, due_by) values ($1, $2, $3, $4, null)',
          [anaHousehold, id, part.id, startsOn],
        )
      }
      expect(await roundsOf(query, id)).toEqual([startsOn])
      await undo(query, id, startsOn)
      const done = await query('select part_id from public.task_part_completions where task_id = $1', [id])
      return { rounds: await roundsOf(query, id), parts: done.rows.map((row) => row.part_id), kitchen: parts[0].id }
    })
    expect(left.rounds).toEqual([])
    expect(left.parts).toEqual([left.kitchen])
  })

  it('una puntual no vuelve a la lista si ya hay otra tarea con su nombre', async () => {
    await expect(
      asUser(db, ana, async (query) => {
        const id = await taskId(query, 'Cepillar suelo')
        await query('insert into public.task_rounds (household_id, task_id) values ($1, $2)', [anaHousehold, id])
        await query(`select public.create_task($1, 'Cepillar suelo', 'one_off', null, null, '{}', '{}')`, [anaHousehold])
        await undo(query, id, null)
      }),
    ).rejects.toMatchObject({ code: '23505' })
  })

  it('si la vuelta se terminó al quitar una parte (US-51), quedan sin hacer las del último día en que se marcaron', async () => {
    const left = await asUser(db, ana, async (query) => {
      const id = await taskId(query, 'Superficies')
      await asAdmin(query, `update public.tasks set frequency = 'interval', interval_days = 7, created_on = created_on - 5 where id = $1`, [id])
      const { rows: parts } = await query('select id, weight from public.task_parts where task_id = $1 order by position', [id])
      const startsOn = await day(-5)
      // Cocina y Salón, ayer; hoy se quita Dormitorio y la vuelta queda terminada.
      for (const part of parts.slice(0, 2)) {
        await asAdmin(
          query,
          `insert into public.task_part_completions (household_id, task_id, part_id, starts_on, due_by, completed_on)
           values ($1, $2, $3, $4, null, (now() at time zone 'Europe/Madrid')::date - 1)`,
          [anaHousehold, id, part.id, startsOn],
        )
      }
      await query(
        `select public.set_task_parts($1, $2, $3, $4, '{}', '{}', $5, null)`,
        [id, parts.map((part) => part.id), [parts[0].id, parts[1].id], [50, 50], startsOn],
      )
      expect(await roundsOf(query, id)).toEqual([startsOn])
      await undo(query, id, startsOn)
      const done = await query('select count(*)::int as done from public.task_part_completions where task_id = $1', [id])
      return { rounds: await roundsOf(query, id), done: done.rows[0].done }
    })
    expect(left).toEqual({ rounds: [], done: 0 })
  })

  it('no una vuelta que no es la última, ni una que no está completada, ni en una tarea cancelada', async () => {
    const [tenDaysAgo, today] = [await day(-10), await day()]
    await expect(
      asUser(db, ana, async (query) => {
        const id = await taskId(query, 'Baño')
        await asAdmin(query, 'insert into public.task_rounds (household_id, task_id, starts_on, completed_on) values ($1, $2, $3, $3)', [anaHousehold, id, tenDaysAgo])
        await query('insert into public.task_rounds (household_id, task_id, starts_on) values ($1, $2, $3)', [anaHousehold, id, today])
        await undo(query, id, tenDaysAgo)
      }),
    ).rejects.toMatchObject({ code: '22023' })
    await expect(
      asUser(db, ana, async (query) => undo(query, await taskId(query, 'Baño'), today)),
    ).rejects.toMatchObject({ code: '22023' })
    await expect(
      asUser(db, ana, async (query) => {
        const id = await taskId(query, 'Baño')
        await query('insert into public.task_rounds (household_id, task_id, starts_on) values ($1, $2, $3)', [anaHousehold, id, today])
        await asAdmin(query, `update public.tasks set cancelled_on = (now() at time zone 'Europe/Madrid')::date where id = $1`, [id])
        await undo(query, id, today)
      }),
    ).rejects.toMatchObject({ code: '22023' })
  })
})

describe('US-43 · seguridad', () => {
  it('nadie deshace una vuelta de otro hogar, y sin sesión tampoco: la vuelta de Ana sigue', async () => {
    const today = await day()
    const id = (await db.query('select id from public.tasks where household_id = $1 and name = $2', [anaHousehold, 'Baño'])).rows[0].id
    await db.query('insert into public.task_rounds (household_id, task_id, starts_on) values ($1, $2, $3)', [anaHousehold, id, today])
    try {
      await expect(asUser(db, bruno, (query) => undo(query, id, today))).rejects.toMatchObject({ code: '42501' })
      await expect(asUser(db, null, (query) => undo(query, id, today))).rejects.toMatchObject({ code: '42501' })
      const { rows } = await db.query('select count(*)::int as rounds from public.task_rounds where task_id = $1', [id])
      expect(rows[0].rounds).toBe(1)
    } finally {
      await db.query('delete from public.task_rounds where task_id = $1', [id])
    }
  })

  it('la app no puede borrar vueltas directamente en la tabla', async () => {
    await expect(
      asUser(db, ana, async (query) => {
        await query('delete from public.task_rounds where household_id = $1', [anaHousehold])
      }),
    ).rejects.toMatchObject({ message: expect.stringContaining('permission denied') })
  })
})
