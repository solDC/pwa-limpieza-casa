import type pg from 'pg'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { asUser, connect, createUser, deleteUsers } from './helpers/database'

// US-59 · Marcar una parte en un día anterior (#117): la función complete_parts_on, con sus
// reglas de seguridad, y la vuelta que se termina con la última parte, el día de la última
// parte hecha. Las fechas, relativas a hoy en Madrid (como la base de datos). Cada
// prueba usa un usuario nuevo, porque los datos de partida se preparan como administrador.

let db: pg.Client
const users: string[] = []

beforeAll(async () => {
  db = connect()
  await db.connect()
})

afterAll(async () => {
  await deleteUsers(db, users)
  await db.end()
})

type Query = (sql: string, params?: unknown[]) => Promise<pg.QueryResult>

async function newUser() {
  const id = await createUser(db)
  users.push(id)
  return id
}

/** Hoy en Madrid más `days` días, como 'YYYY-MM-DD'. */
async function day(days: number) {
  const { rows } = await db.query(
    `select to_char((now() at time zone 'Europe/Madrid')::date + $1::int, 'YYYY-MM-DD') as day`,
    [days],
  )
  return rows[0].day as string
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

/** Una tarea por defecto del hogar del usuario, creada hace 30 días, con sus partes. */
async function taskOf(userId: string, name: string) {
  const { rows } = await db.query(
    `update public.tasks t set created_on = (now() at time zone 'Europe/Madrid')::date - 30
     from public.household_members m
     where m.household_id = t.household_id and m.user_id = $1 and t.name = $2
     returning t.household_id as household, t.id as task,
       (select coalesce(jsonb_object_agg(p.name, p.id), '{}') from public.task_parts p where p.task_id = t.id) as parts`,
    [userId, name],
  )
  return rows[0] as { household: string; task: string; parts: Record<string, string> }
}

const completePartsOn = (
  query: Query,
  task: string,
  startsOn: string | null,
  dueBy: string | null,
  partIds: string[],
  doneOn: string,
) =>
  query("select to_char(public.complete_parts_on($1, $2, $3, $4::uuid[], $5), 'YYYY-MM-DD') as done_on", [
    task,
    startsOn,
    dueBy,
    partIds,
    doneOn,
  ])

const rounds = async (query: Query, task: string) =>
  (
    await query(
      `select to_char(starts_on, 'YYYY-MM-DD') as starts_on, to_char(completed_on, 'YYYY-MM-DD') as completed_on
       from public.task_rounds where task_id = $1 order by completed_on`,
      [task],
    )
  ).rows

const partDays = async (query: Query, task: string) =>
  Object.fromEntries(
    (
      await query(
        `select p.name, to_char(c.completed_on, 'YYYY-MM-DD') as completed_on
         from public.task_part_completions c join public.task_parts p on p.id = c.part_id
         where c.task_id = $1`,
        [task],
      )
    ).rows.map((row) => [row.name as string, row.completed_on as string]),
  )

/**
 * «Superficies» (Cocina, Salón y Dormitorio) pasada a cada 7 días (como administrador), con su
 * vuelta en curso, la que empieza el día en que se creó (hace 30 días). Así no depende del día
 * de la semana.
 */
async function surfaces(userId: string) {
  const target = await taskOf(userId, 'Superficies')
  await db.query(
    `update public.tasks set frequency = 'interval', interval_days = 7, biweekly_start_on = null, weekly_start_on = null
     where id = $1`,
    [target.task],
  )
  return { ...target, startsOn: await day(-30) }
}

describe('US-59 · marcar una parte en un día anterior', () => {
  it('la parte se apunta hecha el día elegido, que devuelve la función, y la vuelta sigue abierta', async () => {
    const ana = await newUser()
    const { task, parts, startsOn } = await surfaces(ana)
    const twoDaysAgo = await day(-2)
    const result = await asUser(db, ana, async (query) => {
      const { rows } = await completePartsOn(query, task, startsOn, null, [parts['Cocina']], twoDaysAgo)
      return { doneOn: rows[0].done_on, parts: await partDays(query, task), rounds: await rounds(query, task) }
    })
    expect(result.doneOn).toBe(twoDaysAgo)
    expect(result.parts).toEqual({ Cocina: twoDaysAgo })
    expect(result.rounds).toEqual([])
  })

  it('varias partes a la vez, también antes que otra ya hecha', async () => {
    const ana = await newUser()
    const { task, parts, startsOn } = await surfaces(ana)
    const [yesterday, threeDaysAgo] = [await day(-1), await day(-3)]
    const result = await asUser(db, ana, async (query) => {
      await completePartsOn(query, task, startsOn, null, [parts['Cocina']], yesterday)
      await completePartsOn(query, task, startsOn, null, [parts['Salón']], threeDaysAgo)
      return partDays(query, task)
    })
    expect(result).toEqual({ Cocina: yesterday, Salón: threeDaysAgo })
  })

  it('con la última parte, la vuelta queda terminada el día de la última parte hecha', async () => {
    const ana = await newUser()
    const { task, parts, startsOn } = await surfaces(ana)
    const [twoDaysAgo, fourDaysAgo, fiveDaysAgo] = [await day(-2), await day(-4), await day(-5)]
    const result = await asUser(db, ana, async (query) => {
      await completePartsOn(query, task, startsOn, null, [parts['Cocina']], twoDaysAgo)
      await completePartsOn(query, task, startsOn, null, [parts['Salón'], parts['Dormitorio']], fiveDaysAgo)
      return rounds(query, task)
    })
    expect(result).toEqual([{ starts_on: startsOn, completed_on: twoDaysAgo }])
    // Y la última, en un día anterior a las demás: la vuelta, el de la última hecha.
    const bea = await newUser()
    const other = await surfaces(bea)
    const result2 = await asUser(db, bea, async (query) => {
      await completePartsOn(query, other.task, other.startsOn, null, [other.parts['Cocina'], other.parts['Salón']], twoDaysAgo)
      await completePartsOn(query, other.task, other.startsOn, null, [other.parts['Dormitorio']], fourDaysAgo)
      return rounds(query, other.task)
    })
    expect(result2).toEqual([{ starts_on: other.startsOn, completed_on: twoDaysAgo }])
  })

  it('al marcar hoy la última parte (sin la función), la vuelta queda terminada el día de la última hecha: hoy', async () => {
    const ana = await newUser()
    const { household, task, parts, startsOn } = await surfaces(ana)
    const twoDaysAgo = await day(-2)
    const result = await asUser(db, ana, async (query) => {
      await completePartsOn(query, task, startsOn, null, [parts['Cocina'], parts['Salón']], twoDaysAgo)
      await query(
        'insert into public.task_part_completions (household_id, task_id, part_id, starts_on) values ($1, $2, $3, $4)',
        [household, task, parts['Dormitorio'], startsOn],
      )
      return rounds(query, task)
    })
    expect(result).toEqual([{ starts_on: startsOn, completed_on: await day(0) }])
  })

  it('«No la hice» deshace las partes hechas el último día de las que siguen, no las de una parte quitada', async () => {
    const ana = await newUser()
    const { household, task, parts, startsOn } = await surfaces(ana)
    // Dormitorio hecha hoy y quitada después (como administrador; Salón se queda su peso).
    await db.query(
      `insert into public.task_part_completions (household_id, task_id, part_id, starts_on, completed_on)
       values ($1, $2, $3, $4, (now() at time zone 'Europe/Madrid')::date)`,
      [household, task, parts['Dormitorio'], startsOn],
    )
    await db.query('begin')
    await db.query(`update public.task_parts set archived_on = (now() at time zone 'Europe/Madrid')::date where id = $1`, [
      parts['Dormitorio'],
    ])
    await db.query('update public.task_parts set weight = 50 where id = $1', [parts['Salón']])
    await db.query('commit')
    const [today, twoDaysAgo] = [await day(0), await day(-2)]
    const result = await asUser(db, ana, async (query) => {
      await completePartsOn(query, task, startsOn, null, [parts['Cocina'], parts['Salón']], twoDaysAgo)
      const closed = await rounds(query, task)
      await query('select public.undo_round($1, $2)', [task, startsOn])
      return { closed, rounds: await rounds(query, task), parts: await partDays(query, task) }
    })
    expect(result.closed).toEqual([{ starts_on: startsOn, completed_on: twoDaysAgo }])
    expect(result.rounds).toEqual([])
    expect(result.parts).toEqual({ Dormitorio: today })
  })

  it('no un día futuro (23514)', async () => {
    const ana = await newUser()
    const { task, parts, startsOn } = await surfaces(ana)
    const tomorrow = await day(1)
    await expect(
      asUser(db, ana, (query) => completePartsOn(query, task, startsOn, null, [parts['Cocina']], tomorrow)),
    ).rejects.toMatchObject({ code: '23514' })
  })

  it('no antes del día en que se creó la tarea (22023)', async () => {
    const ana = await newUser()
    const { task, parts, startsOn } = await surfaces(ana)
    const longAgo = await day(-31)
    await expect(
      asUser(db, ana, (query) => completePartsOn(query, task, startsOn, null, [parts['Cocina']], longAgo)),
    ).rejects.toMatchObject({ code: '22023' })
  })

  it('no antes del día en que se cambió su frecuencia (22023)', async () => {
    const ana = await newUser()
    const { task, parts, startsOn } = await surfaces(ana)
    await db.query(
      `update public.tasks set frequency_changed_on = (now() at time zone 'Europe/Madrid')::date - 1 where id = $1`,
      [task],
    )
    const twoDaysAgo = await day(-2)
    await expect(
      asUser(db, ana, (query) => completePartsOn(query, task, startsOn, null, [parts['Cocina']], twoDaysAgo)),
    ).rejects.toMatchObject({ code: '22023' })
  })

  it('solo después de la última vez que se hizo (22023)', async () => {
    const ana = await newUser()
    const { household, task, parts } = await surfaces(ana)
    const threeDaysAgo = await day(-3)
    await db.query(
      `insert into public.task_rounds (household_id, task_id, starts_on, completed_on) values ($1, $2, $3, $4)`,
      [household, task, await day(-10), threeDaysAgo],
    )
    const startsOn = await day(4)
    await expect(
      asUser(db, ana, (query) => completePartsOn(query, task, startsOn, null, [parts['Cocina']], threeDaysAgo)),
    ).rejects.toMatchObject({ code: '22023' })
    const twoDaysAgo = await day(-2)
    const doneOn = await asUser(
      db,
      ana,
      async (query) => (await completePartsOn(query, task, startsOn, null, [parts['Cocina']], twoDaysAgo)).rows[0].done_on,
    )
    expect(doneOn).toBe(twoDaysAgo)
  })

  it('una de fin de semana, solo dentro de su vuelta (23514)', async () => {
    const ana = await newUser()
    const { task, parts } = await taskOf(ana, 'Superficies')
    const round = await weekend()
    const friday = await db.query(`select to_char($1::date - 1, 'YYYY-MM-DD') as d`, [round.starts_on])
    await expect(
      asUser(db, ana, (query) => completePartsOn(query, task, round.starts_on, round.due_by, [parts['Cocina']], friday.rows[0].d)),
    ).rejects.toMatchObject({ code: '23514' })
  })

  it('una de fin de semana, solo la vuelta de ahora (22023)', async () => {
    const ana = await newUser()
    const { task, parts } = await taskOf(ana, 'Superficies')
    const old = await weekend(-1)
    await expect(
      asUser(db, ana, (query) => completePartsOn(query, task, old.starts_on, old.due_by, [parts['Cocina']], old.starts_on)),
    ).rejects.toMatchObject({ code: '22023' })
  })

  it('no una parte ya hecha en la vuelta (23505)', async () => {
    const ana = await newUser()
    const { task, parts, startsOn } = await surfaces(ana)
    const [yesterday, twoDaysAgo] = [await day(-1), await day(-2)]
    await expect(
      asUser(db, ana, async (query) => {
        await completePartsOn(query, task, startsOn, null, [parts['Cocina']], yesterday)
        return completePartsOn(query, task, startsOn, null, [parts['Cocina']], twoDaysAgo)
      }),
    ).rejects.toMatchObject({ code: '23505' })
  })

  it('no una vuelta ya hecha (23505)', async () => {
    const ana = await newUser()
    const { household, task, parts, startsOn } = await surfaces(ana)
    await db.query(
      `insert into public.task_rounds (household_id, task_id, starts_on, completed_on) values ($1, $2, $3, $4)`,
      [household, task, startsOn, await day(-3)],
    )
    const yesterday = await day(-1)
    await expect(
      asUser(db, ana, (query) => completePartsOn(query, task, startsOn, null, [parts['Cocina']], yesterday)),
    ).rejects.toMatchObject({ code: '23505' })
  })

  it('no sin partes, ni con una que no es de la tarea (22023)', async () => {
    const ana = await newUser()
    const { task, startsOn } = await surfaces(ana)
    const yesterday = await day(-1)
    await expect(asUser(db, ana, (query) => completePartsOn(query, task, startsOn, null, [], yesterday))).rejects.toMatchObject({
      code: '22023',
    })
    const otherPart = '00000000-0000-0000-0000-000000000000'
    await expect(
      asUser(db, ana, (query) => completePartsOn(query, task, startsOn, null, [otherPart], yesterday)),
    ).rejects.toMatchObject({ code: '22023' })
  })

  it('no una parte quitada (22023)', async () => {
    const ana = await newUser()
    const { task, parts, startsOn } = await surfaces(ana)
    // Cocina quitada (como administrador), y Salón con su peso: siguen sumando 100.
    await db.query('begin')
    await db.query(`update public.task_parts set archived_on = (now() at time zone 'Europe/Madrid')::date where id = $1`, [
      parts['Cocina'],
    ])
    await db.query('update public.task_parts set weight = 75 where id = $1', [parts['Salón']])
    await db.query('commit')
    const yesterday = await day(-1)
    await expect(
      asUser(db, ana, (query) => completePartsOn(query, task, startsOn, null, [parts['Cocina']], yesterday)),
    ).rejects.toMatchObject({ code: '22023' })
  })

  it('no una tarea cancelada (22023)', async () => {
    const ana = await newUser()
    const { task, parts, startsOn } = await surfaces(ana)
    await db.query(`update public.tasks set cancelled_on = (now() at time zone 'Europe/Madrid')::date where id = $1`, [task])
    const yesterday = await day(-1)
    await expect(
      asUser(db, ana, (query) => completePartsOn(query, task, startsOn, null, [parts['Cocina']], yesterday)),
    ).rejects.toMatchObject({ code: '22023' })
  })

  it('no la tarea de otro hogar (42501)', async () => {
    const ana = await newUser()
    const bruno = await newUser()
    const { task, parts, startsOn } = await surfaces(ana)
    const yesterday = await day(-1)
    await expect(
      asUser(db, bruno, (query) => completePartsOn(query, task, startsOn, null, [parts['Cocina']], yesterday)),
    ).rejects.toMatchObject({ code: '42501' })
  })

  it('sin sesión no se puede usar', async () => {
    const ana = await newUser()
    const { task, parts, startsOn } = await surfaces(ana)
    const yesterday = await day(-1)
    await expect(
      asUser(db, null, (query) => completePartsOn(query, task, startsOn, null, [parts['Cocina']], yesterday)),
    ).rejects.toThrow(/permission denied/)
  })

  it('la app sigue sin poder escribir el día de una parte directamente', async () => {
    const ana = await newUser()
    const { household, task, parts, startsOn } = await surfaces(ana)
    const yesterday = await day(-1)
    await expect(
      asUser(db, ana, (query) =>
        query(
          'insert into public.task_part_completions (household_id, task_id, part_id, starts_on, completed_on) values ($1, $2, $3, $4, $5)',
          [household, task, parts['Cocina'], startsOn, yesterday],
        ),
      ),
    ).rejects.toThrow(/permission denied/)
  })
})
