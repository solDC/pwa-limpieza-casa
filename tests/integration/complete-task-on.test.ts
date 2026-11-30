import type pg from 'pg'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { asUser, connect, createUser, deleteUsers } from './helpers/database'

// US-46 · Marcar como hecha en un día anterior (#65): la función complete_task_on, con sus
// reglas de seguridad. Las fechas, relativas a hoy en Madrid (como la base de datos). Cada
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

const completeOn = (query: Query, task: string, startsOn: string | null, dueBy: string | null, doneOn: string) =>
  query('select to_char(public.complete_task_on($1, $2, $3, $4), \'YYYY-MM-DD\') as done_on', [
    task,
    startsOn,
    dueBy,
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

describe('US-46 · marcar como hecha en un día anterior', () => {
  it('una de cada N días se apunta hecha el día elegido, que devuelve la función', async () => {
    const ana = await newUser()
    const { task } = await taskOf(ana, 'Baño')
    const twoDaysAgo = await day(-2)
    const result = await asUser(db, ana, async (query) => {
      const { rows } = await completeOn(query, task, twoDaysAgo, null, twoDaysAgo)
      return { doneOn: rows[0].done_on, rounds: await rounds(query, task) }
    })
    expect(result.doneOn).toBe(twoDaysAgo)
    expect(result.rounds).toEqual([{ starts_on: twoDaysAgo, completed_on: twoDaysAgo }])
  })

  it('también hoy', async () => {
    const ana = await newUser()
    const { task } = await taskOf(ana, 'Baño')
    const today = await day(0)
    const doneOn = await asUser(db, ana, async (query) => (await completeOn(query, task, today, null, today)).rows[0].done_on)
    expect(doneOn).toBe(today)
  })

  it('no un día futuro (23514)', async () => {
    const ana = await newUser()
    const { task } = await taskOf(ana, 'Baño')
    const tomorrow = await day(1)
    await expect(asUser(db, ana, (query) => completeOn(query, task, tomorrow, null, tomorrow))).rejects.toMatchObject({
      code: '23514',
    })
  })

  it('no antes del día en que se creó la tarea (22023)', async () => {
    const ana = await newUser()
    const { task } = await taskOf(ana, 'Baño')
    await db.query(`update public.tasks set created_on = (now() at time zone 'Europe/Madrid')::date where id = $1`, [task])
    const yesterday = await day(-1)
    await expect(asUser(db, ana, (query) => completeOn(query, task, yesterday, null, yesterday))).rejects.toMatchObject({
      code: '22023',
    })
  })

  it('no antes del día en que se cambió su frecuencia (22023)', async () => {
    const ana = await newUser()
    const { task } = await taskOf(ana, 'Baño')
    await db.query(
      `update public.tasks set frequency_changed_on = (now() at time zone 'Europe/Madrid')::date - 1 where id = $1`,
      [task],
    )
    const twoDaysAgo = await day(-2)
    await expect(asUser(db, ana, (query) => completeOn(query, task, twoDaysAgo, null, twoDaysAgo))).rejects.toMatchObject({
      code: '22023',
    })
  })

  it('una de cada N días, solo después de la última vez que se hizo (22023)', async () => {
    const ana = await newUser()
    const { household, task } = await taskOf(ana, 'Baño')
    const threeDaysAgo = await day(-3)
    await db.query(
      `insert into public.task_rounds (household_id, task_id, starts_on, completed_on) values ($1, $2, $3, $3)`,
      [household, task, await day(-6)],
    )
    await db.query(
      `insert into public.task_rounds (household_id, task_id, starts_on, completed_on) values ($1, $2, $3, $3)`,
      [household, task, threeDaysAgo],
    )
    await expect(
      asUser(db, ana, async (query) => completeOn(query, task, await day(0), null, threeDaysAgo)),
    ).rejects.toMatchObject({ code: '22023' })
    const twoDaysAgo = await day(-2)
    const today = await day(0)
    const doneOn = await asUser(db, ana, async (query) => (await completeOn(query, task, today, null, twoDaysAgo)).rows[0].done_on)
    expect(doneOn).toBe(twoDaysAgo)
  })

  /**
   * «Superficies» pasada a cada 7 días (como administrador), con Cocina hecha hace 3 días en su
   * vuelta en curso, la que empieza el día en que se creó. Así no depende del día de la semana.
   */
  async function surfacesWithKitchenDone(userId: string) {
    const target = await taskOf(userId, 'Superficies')
    await db.query(
      `update public.tasks set frequency = 'interval', interval_days = 7, biweekly_start_on = null, weekly_start_on = null
       where id = $1`,
      [target.task],
    )
    const startsOn = await day(-30)
    await db.query(
      `insert into public.task_part_completions (household_id, task_id, part_id, starts_on, completed_on)
       values ($1, $2, $3, $4, (now() at time zone 'Europe/Madrid')::date - 3)`,
      [target.household, target.task, target.parts['Cocina'], startsOn],
    )
    return { ...target, startsOn }
  }

  it('con partes, las que faltan quedan hechas ese día y la vuelta, terminada ese día', async () => {
    const ana = await newUser()
    const { task, startsOn } = await surfacesWithKitchenDone(ana)
    const [threeDaysAgo, yesterday] = [await day(-3), await day(-1)]
    const result = await asUser(db, ana, async (query) => {
      await completeOn(query, task, startsOn, null, yesterday)
      return { rounds: await rounds(query, task), parts: await partDays(query, task) }
    })
    expect(result.rounds).toEqual([{ starts_on: startsOn, completed_on: yesterday }])
    expect(result.parts).toEqual({ Cocina: threeDaysAgo, Salón: yesterday, Dormitorio: yesterday })
  })

  it('con partes ya hechas, no antes del último día en que se hizo una (22023)', async () => {
    const ana = await newUser()
    const { task, startsOn } = await surfacesWithKitchenDone(ana)
    const fourDaysAgo = await day(-4)
    await expect(asUser(db, ana, (query) => completeOn(query, task, startsOn, null, fourDaysAgo))).rejects.toMatchObject({
      code: '22023',
    })
  })

  it('una de fin de semana, solo dentro de su vuelta (23514)', async () => {
    const ana = await newUser()
    const { task } = await taskOf(ana, 'Superficies')
    const round = await weekend()
    const friday = await db.query(`select to_char($1::date - 1, 'YYYY-MM-DD') as d`, [round.starts_on])
    await expect(
      asUser(db, ana, (query) => completeOn(query, task, round.starts_on, round.due_by, friday.rows[0].d)),
    ).rejects.toMatchObject({ code: '23514' })
  })

  it('una de fin de semana, solo la vuelta de ahora: no una antigua, aunque sea dentro de su plazo (22023)', async () => {
    const ana = await newUser()
    const { task } = await taskOf(ana, 'Superficies')
    const old = await weekend(-1)
    await expect(
      asUser(db, ana, (query) => completeOn(query, task, old.starts_on, old.due_by, old.starts_on)),
    ).rejects.toMatchObject({ code: '22023' })
  })

  it('con cualquier frecuencia, solo después de la última vez que se hizo (22023)', async () => {
    // Una puntual hecha ayer con la frecuencia que tenía antes (US-53).
    const ana = await newUser()
    const { household, task } = await taskOf(ana, 'Cepillar suelo')
    const yesterday = await day(-1)
    await db.query(
      `insert into public.task_rounds (household_id, task_id, starts_on, completed_on) values ($1, $2, $3, $3)`,
      [household, task, yesterday],
    )
    await expect(asUser(db, ana, (query) => completeOn(query, task, null, null, yesterday))).rejects.toMatchObject({
      code: '22023',
    })
  })

  it('una puntual, en su vuelta sin fecha, y desaparece de las pendientes', async () => {
    const ana = await newUser()
    const { task } = await taskOf(ana, 'Cepillar suelo')
    const yesterday = await day(-1)
    const result = await asUser(db, ana, async (query) => {
      await completeOn(query, task, null, null, yesterday)
      return rounds(query, task)
    })
    expect(result).toEqual([{ starts_on: null, completed_on: yesterday }])
  })

  it('no una vuelta ya hecha (23505)', async () => {
    const ana = await newUser()
    const { household, task } = await taskOf(ana, 'Cepillar suelo')
    // Hecha como puntual hace 2 días: ayer va después, pero la vuelta (sin fecha) ya está.
    await db.query(
      `insert into public.task_rounds (household_id, task_id, completed_on)
       values ($1, $2, (now() at time zone 'Europe/Madrid')::date - 2)`,
      [household, task],
    )
    const yesterday = await day(-1)
    await expect(asUser(db, ana, (query) => completeOn(query, task, null, null, yesterday))).rejects.toMatchObject({
      code: '23505',
    })
  })

  it('no una tarea cancelada (22023)', async () => {
    const ana = await newUser()
    const { task } = await taskOf(ana, 'Baño')
    await db.query(`update public.tasks set cancelled_on = (now() at time zone 'Europe/Madrid')::date where id = $1`, [task])
    const yesterday = await day(-1)
    await expect(asUser(db, ana, (query) => completeOn(query, task, yesterday, null, yesterday))).rejects.toMatchObject({
      code: '22023',
    })
  })

  it('no la tarea de otro hogar (42501)', async () => {
    const ana = await newUser()
    const bruno = await newUser()
    const { task } = await taskOf(ana, 'Baño')
    const yesterday = await day(-1)
    await expect(asUser(db, bruno, (query) => completeOn(query, task, yesterday, null, yesterday))).rejects.toMatchObject({
      code: '42501',
    })
  })

  it('sin sesión no se puede usar', async () => {
    const ana = await newUser()
    const { task } = await taskOf(ana, 'Baño')
    const yesterday = await day(-1)
    await expect(asUser(db, null, (query) => completeOn(query, task, yesterday, null, yesterday))).rejects.toThrow(
      /permission denied/,
    )
  })

  it('la app sigue sin poder escribir el día directamente', async () => {
    const ana = await newUser()
    const { household, task } = await taskOf(ana, 'Baño')
    const yesterday = await day(-1)
    await expect(
      asUser(db, ana, (query) =>
        query(
          'insert into public.task_rounds (household_id, task_id, starts_on, completed_on) values ($1, $2, $3, $3)',
          [household, task, yesterday],
        ),
      ),
    ).rejects.toThrow(/permission denied/)
  })
})
