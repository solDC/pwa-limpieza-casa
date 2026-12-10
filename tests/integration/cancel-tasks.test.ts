import type pg from 'pg'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { asUser, connect, createUser, deleteUsers } from './helpers/database'

// US-71 · Cancelar varias tareas a la vez (#153): la función cancel_tasks, con sus reglas de
// seguridad. Hace lo mismo que cancel_task (US-32) con varias tareas, todas o ninguna.

let db: pg.Client
let ana: string
let bruno: string
let anaHousehold: string
let brunoHousehold: string

beforeAll(async () => {
  db = connect()
  await db.connect()
  ana = await createUser(db)
  bruno = await createUser(db)
  const household = async (user: string) =>
    (await db.query('select household_id from public.household_members where user_id = $1', [user])).rows[0].household_id
  anaHousehold = await household(ana)
  brunoHousehold = await household(bruno)
})

afterAll(async () => {
  await deleteUsers(db, [ana, bruno])
  await db.end()
})

type Query = (sql: string, params?: unknown[]) => Promise<pg.QueryResult>

async function taskId(query: Query, household: string, name: string): Promise<string> {
  const { rows } = await query('select id from public.tasks where household_id = $1 and name = $2', [household, name])
  return rows[0].id
}

const cancelAll = (query: Query, ids: string[]) => query('select public.cancel_tasks($1::uuid[])', [ids])

/** Cómo quedan esas tareas: cuáles están canceladas hoy y cuáles no. */
async function state(query: Query, ids: string[]) {
  const { rows } = await query(
    `select name, cancelled_on = (now() at time zone 'Europe/Madrid')::date as cancelled_today, cancelled_on is null as active
     from public.tasks where id = any($1::uuid[]) order by name`,
    [ids],
  )
  return rows
}

describe('US-71 · cancelar varias tareas a la vez', () => {
  it('cancelo varias tareas de mi hogar: quedan canceladas hoy, sin borrarse, con sus vueltas; las demás no cambian', async () => {
    const result = await asUser(db, ana, async (query) => {
      const bathroom = await taskId(query, anaHousehold, 'Baño')
      const windows = await taskId(query, anaHousehold, 'Cristales y espejos')
      const floor = await taskId(query, anaHousehold, 'Cepillar suelo')
      await query(
        `insert into public.task_rounds (household_id, task_id, starts_on) values ($1, $2, (now() at time zone 'Europe/Madrid')::date)`,
        [anaHousehold, bathroom],
      )
      await cancelAll(query, [bathroom, windows])
      const rounds = (await query('select count(*)::int as count from public.task_rounds where task_id = $1', [bathroom])).rows[0].count
      return { tasks: await state(query, [bathroom, windows, floor]), rounds }
    })
    expect(result.tasks).toEqual([
      { name: 'Baño', cancelled_today: true, active: false },
      { name: 'Cepillar suelo', cancelled_today: null, active: true },
      { name: 'Cristales y espejos', cancelled_today: true, active: false },
    ])
    expect(result.rounds).toBe(1)
  })

  it('una que ya estaba cancelada (en otro dispositivo) se queda como estaba, y las demás se cancelan', async () => {
    const result = await asUser(db, ana, async (query) => {
      const bathroom = await taskId(query, anaHousehold, 'Baño')
      const windows = await taskId(query, anaHousehold, 'Cristales y espejos')
      await query('select public.cancel_task($1)', [bathroom])
      await cancelAll(query, [bathroom, windows])
      return state(query, [bathroom, windows])
    })
    expect(result).toEqual([
      { name: 'Baño', cancelled_today: true, active: false },
      { name: 'Cristales y espejos', cancelled_today: true, active: false },
    ])
  })

  it('el día de una que ya estaba cancelada no cambia', async () => {
    const id = (await db.query('select id from public.tasks where household_id = $1 and name = $2', [anaHousehold, 'Baño'])).rows[0].id
    // Creada hace una semana (no se puede cancelar antes de crearla) y cancelada hace 3 días.
    await db.query(
      `update public.tasks set created_on = (now() at time zone 'Europe/Madrid')::date - 7,
         cancelled_on = (now() at time zone 'Europe/Madrid')::date - 3 where id = $1`,
      [id],
    )
    try {
      const daysAgo = await asUser(db, ana, async (query) => {
        await cancelAll(query, [id, await taskId(query, anaHousehold, 'Cristales y espejos')])
        const { rows } = await query(`select (now() at time zone 'Europe/Madrid')::date - cancelled_on as days from public.tasks where id = $1`, [id])
        return rows[0].days
      })
      expect(daysAgo).toBe(3)
    } finally {
      await db.query('update public.tasks set cancelled_on = null where id = $1', [id])
    }
  })

  it('sus nombres quedan libres, y se reactivan una a una desde el histórico', async () => {
    const result = await asUser(db, ana, async (query) => {
      const bathroom = await taskId(query, anaHousehold, 'Baño')
      const windows = await taskId(query, anaHousehold, 'Cristales y espejos')
      await cancelAll(query, [bathroom, windows])
      await query(`select public.create_task($1, 'Cristales y espejos', 'interval', 30, null, '{}', '{}')`, [anaHousehold])
      await query('select public.restore_task($1)', [bathroom])
      return state(query, [bathroom, windows])
    })
    expect(result).toEqual([
      { name: 'Baño', cancelled_today: null, active: true },
      { name: 'Cristales y espejos', cancelled_today: true, active: false },
    ])
  })

  it('la misma tarea dos veces en la lista se cancela una vez', async () => {
    const result = await asUser(db, ana, async (query) => {
      const bathroom = await taskId(query, anaHousehold, 'Baño')
      await cancelAll(query, [bathroom, bathroom])
      return state(query, [bathroom])
    })
    expect(result).toEqual([{ name: 'Baño', cancelled_today: true, active: false }])
  })

  it('sin ninguna tarea no hace nada: lo rechaza', async () => {
    await expect(asUser(db, ana, (query) => cancelAll(query, []))).rejects.toMatchObject({ code: '22023' })
  })
})

describe('US-71 · seguridad', () => {
  it('si una es de otro hogar (o no existe), no se cancela ninguna', async () => {
    const mine = (await db.query('select id from public.tasks where household_id = $1 and name = $2', [anaHousehold, 'Baño'])).rows[0].id
    const theirs = (await db.query('select id from public.tasks where household_id = $1 and name = $2', [brunoHousehold, 'Baño'])).rows[0].id
    await expect(asUser(db, ana, (query) => cancelAll(query, [mine, theirs]))).rejects.toMatchObject({ code: '42501' })
    await expect(
      asUser(db, ana, (query) => cancelAll(query, [mine, '00000000-0000-0000-0000-000000000000'])),
    ).rejects.toMatchObject({ code: '42501' })
    const { rows } = await db.query('select cancelled_on from public.tasks where id = any($1::uuid[])', [[mine, theirs]])
    expect(rows.map((row) => row.cancelled_on)).toEqual([null, null])
  })

  it('nadie cancela tareas de otro hogar, y sin sesión tampoco', async () => {
    const id = (await db.query('select id from public.tasks where household_id = $1 and name = $2', [anaHousehold, 'Baño'])).rows[0].id
    await expect(asUser(db, bruno, (query) => cancelAll(query, [id]))).rejects.toMatchObject({ code: '42501' })
    await expect(asUser(db, null, (query) => cancelAll(query, [id]))).rejects.toMatchObject({ code: '42501' })
    const { rows } = await db.query('select cancelled_on from public.tasks where id = $1', [id])
    expect(rows[0].cancelled_on).toBeNull()
  })
})
