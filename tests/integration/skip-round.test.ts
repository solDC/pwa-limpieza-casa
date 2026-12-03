import type pg from 'pg'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { asUser, connect, createUser, deleteUsers } from './helpers/database'

// US-49 · Saltarse una vuelta (#72): la columna task_rounds.skipped y la función skip_round,
// con sus reglas de seguridad; y que undo_round, al deshacer un salto, no borra las partes
// hechas. Las fechas, relativas a hoy en Madrid (como la base de datos).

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

/** El sábado de la vuelta de fin de semana de hoy (hoy, si es sábado). */
async function thisSaturday(): Promise<string> {
  const { rows } = await db.query(
    `select to_char(d - ((extract(dow from d)::int + 1) % 7), 'YYYY-MM-DD') as day
     from (select (now() at time zone 'Europe/Madrid')::date as d) as madrid`,
  )
  return rows[0].day
}

/** Como administrador, dentro de asUser: lo que la app no puede hacer (fechas pasadas). */
async function asAdmin(query: Query, sql: string, params: unknown[]) {
  await query('reset role')
  await query(sql, params)
  await query('set local role authenticated')
}

const skip = (query: Query, id: string, startsOn: string | null, dueBy: string | null) =>
  query('select public.skip_round($1, $2, $3)', [id, startsOn, dueBy])

const roundsOf = async (query: Query, id: string) =>
  (
    await query(
      `select to_char(starts_on, 'YYYY-MM-DD') as starts_on, to_char(completed_on, 'YYYY-MM-DD') as completed_on, skipped
       from public.task_rounds where task_id = $1 order by completed_on`,
      [id],
    )
  ).rows

describe('US-49 · saltar una vuelta', () => {
  it('una de cada N días que toca hoy: se apunta como vuelta saltada, hoy, y devuelve ese día', async () => {
    const today = await day()
    const result = await asUser(db, ana, async (query) => {
      const id = await taskId(query, 'Baño')
      const { rows } = await query(`select to_char(public.skip_round($1, $2, null), 'YYYY-MM-DD') as day`, [id, today])
      return { day: rows[0].day, rounds: await roundsOf(query, id) }
    })
    expect(result).toEqual({ day: today, rounds: [{ starts_on: today, completed_on: today, skipped: true }] })
  })

  it('una de fin de semana, durante su vuelta (del sábado al viernes)', async () => {
    const saturday = await thisSaturday()
    const rounds = await asUser(db, ana, async (query) => {
      const id = await taskId(query, 'Superficies')
      await asAdmin(query, 'update public.tasks set created_on = $2 where id = $1', [id, await day(-30)])
      await skip(query, id, saturday, await thisFriday())
      return roundsOf(query, id)
    })
    expect(rounds).toEqual([{ starts_on: saturday, completed_on: await day(), skipped: true }])
  })

  it('vacía el día elegido para la próxima vez (US-41), como al hacerla', async () => {
    const yesterday = await day(-1)
    const nextDueOn = await asUser(db, ana, async (query) => {
      const id = await taskId(query, 'Baño')
      await asAdmin(query, 'update public.tasks set created_on = $2, next_due_on = $3 where id = $1', [id, await day(-10), yesterday])
      await skip(query, id, await day(-10), null)
      const { rows } = await query('select next_due_on from public.tasks where id = $1', [id])
      return rows[0].next_due_on
    })
    expect(nextDueOn).toBeNull()
  })

  it('no una vuelta que aún no toca (ni de cada N días con el día elegido en el futuro, ni un finde futuro)', async () => {
    const tomorrow = await day(1)
    await expect(
      asUser(db, ana, async (query) => {
        const id = await taskId(query, 'Baño')
        await query('select public.set_task_next_due_on($1, $2)', [id, tomorrow])
        await skip(query, id, await day(), null)
      }),
    ).rejects.toMatchObject({ code: '22023', message: expect.stringMatching(/aún no toca/) })
    // El finde de la semana que viene.
    const nextSaturday = await day(7 - (await dayOfWeekOffset()))
    await expect(
      asUser(db, ana, async (query) => skip(query, await taskId(query, 'Superficies'), nextSaturday, await day(13 - (await dayOfWeekOffset())))),
    ).rejects.toMatchObject({ code: '22023' })
  })

  it('una de cada N días con el día elegido antes de que empiece su vuelta (US-41): ya se puede saltar', async () => {
    const [yesterday, today] = [await day(-1), await day()]
    const rounds = await asUser(db, ana, async (query) => {
      const id = await taskId(query, 'Baño')
      // Hecha ayer: su vuelta empieza dentro de 2 días, pero se ha adelantado a hoy.
      await asAdmin(query, 'update public.tasks set created_on = $2 where id = $1', [id, await day(-10)])
      await asAdmin(
        query,
        'insert into public.task_rounds (household_id, task_id, starts_on, completed_on) values ($1, $2, $3, $3)',
        [anaHousehold, id, yesterday],
      )
      await query('select public.set_task_next_due_on($1, $2)', [id, today])
      await skip(query, id, await day(2), null)
      return roundsOf(query, id)
    })
    expect(rounds.map((round) => round.skipped)).toEqual([false, true])
  })

  it('una vuelta de fin de semana que no incluye hoy: 23514, como al marcarla', async () => {
    const lastSaturday = await day(-7 - (await dayOfWeekOffset()))
    await expect(
      asUser(db, ana, async (query) => {
        const id = await taskId(query, 'Superficies')
        await asAdmin(query, 'update public.tasks set created_on = $2 where id = $1', [id, await day(-30)])
        await skip(query, id, lastSaturday, await day(-1 - (await dayOfWeekOffset())))
      }),
    ).rejects.toMatchObject({ code: '23514' })
  })

  it('una puntual no se puede saltar (se cancela), ni una tarea cancelada', async () => {
    await expect(
      asUser(db, ana, async (query) => skip(query, await taskId(query, 'Cepillar suelo'), null, null)),
    ).rejects.toMatchObject({ code: '22023', message: expect.stringMatching(/puntual/) })
    await expect(
      asUser(db, ana, async (query) => {
        const id = await taskId(query, 'Baño')
        await query('select public.cancel_task($1)', [id])
        await skip(query, id, await day(), null)
      }),
    ).rejects.toMatchObject({ code: '22023' })
  })

  it('no dos veces la misma vuelta, ni el día en que ya se hizo otra (23505)', async () => {
    const today = await day()
    await expect(
      asUser(db, ana, async (query) => {
        const id = await taskId(query, 'Baño')
        await skip(query, id, today, null)
        await skip(query, id, today, null)
      }),
    ).rejects.toMatchObject({ code: '23505' })
  })

  it('nadie salta una vuelta de otro hogar, y sin sesión tampoco', async () => {
    const today = await day()
    await expect(
      asUser(db, ana, async (query) => {
        const id = await taskId(query, 'Baño')
        await query(`select set_config('request.jwt.claims', $1, true)`, [
          JSON.stringify({ sub: bruno, role: 'authenticated' }),
        ])
        await skip(query, id, today, null)
      }),
    ).rejects.toMatchObject({ code: '42501' })
    const { rows } = await db.query('select id from public.tasks where household_id = $1 and name = $2', [anaHousehold, 'Baño'])
    await expect(asUser(db, null, (query) => skip(query, rows[0].id, today, null))).rejects.toThrow(/permission denied/)
  })

  it('la app no puede apuntar una vuelta saltada directamente', async () => {
    await expect(
      asUser(db, ana, async (query) => {
        const id = await taskId(query, 'Baño')
        await query('insert into public.task_rounds (household_id, task_id, starts_on, skipped) values ($1, $2, current_date, true)', [
          anaHousehold,
          id,
        ])
      }),
    ).rejects.toThrow(/permission denied/)
  })
})

describe('US-49 · deshacer un salto', () => {
  it('quita la vuelta saltada y deja hechas las partes que se hicieron antes de saltarla', async () => {
    const saturday = await thisSaturday()
    const left = await asUser(db, ana, async (query) => {
      const id = await taskId(query, 'Superficies')
      await asAdmin(query, 'update public.tasks set created_on = $2 where id = $1', [id, await day(-30)])
      const dueBy = await thisFriday()
      const { rows: parts } = await query('select id from public.task_parts where task_id = $1 order by position', [id])
      await query(
        'insert into public.task_part_completions (household_id, task_id, part_id, starts_on, due_by) values ($1, $2, $3, $4, $5)',
        [anaHousehold, id, parts[0].id, saturday, dueBy],
      )
      await skip(query, id, saturday, dueBy)
      await query('select public.undo_round($1, $2)', [id, saturday])
      const rounds = await roundsOf(query, id)
      const { rows: done } = await query('select count(*)::int as count from public.task_part_completions where task_id = $1', [id])
      return { rounds, done: done[0].count }
    })
    expect(left).toEqual({ rounds: [], done: 1 })
  })

  it('en una de cada N días, vuelve a estar por hacer', async () => {
    const today = await day()
    const left = await asUser(db, ana, async (query) => {
      const id = await taskId(query, 'Baño')
      await skip(query, id, today, null)
      await query('select public.undo_round($1, $2)', [id, today])
      return roundsOf(query, id)
    })
    expect(left).toEqual([])
  })
})

/** Cuántos días han pasado desde el sábado de esta vuelta (0 el sábado, 6 el viernes). */
async function dayOfWeekOffset(): Promise<number> {
  const { rows } = await db.query(
    `select ((extract(dow from (now() at time zone 'Europe/Madrid')::date)::int + 1) % 7) as offset`,
  )
  return rows[0].offset
}

/** El viernes en que acaba el plazo de la vuelta de fin de semana de hoy. */
async function thisFriday(): Promise<string> {
  return day(6 - (await dayOfWeekOffset()))
}
