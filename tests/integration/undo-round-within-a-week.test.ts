import type pg from 'pg'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { asUser, connect, createUser, deleteUsers } from './helpers/database'

// US-63 · «No la hice» y «Reactivar» en el menú del histórico, con plazo (#126): undo_round
// solo deshace una vuelta hecha hace 7 días o menos. La cancelación (restore_task) no tiene
// plazo. Las fechas, relativas a hoy en Madrid (como la base de datos).

let db: pg.Client
let ana: string
let anaHousehold: string

beforeAll(async () => {
  db = connect()
  await db.connect()
  ana = await createUser(db)
  const { rows } = await db.query('select household_id from public.household_members where user_id = $1', [ana])
  anaHousehold = rows[0].household_id
})

afterAll(async () => {
  await deleteUsers(db, [ana])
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

/** Baño (cada 3 días) hecho hace `daysAgo` días, y después deshecho. Devuelve las vueltas que quedan. */
async function undoBathroomDoneDaysAgo(daysAgo: number): Promise<number> {
  const doneOn = await day(-daysAgo)
  return asUser(db, ana, async (query) => {
    const id = await taskId(query, 'Baño')
    await asAdmin(
      query,
      'insert into public.task_rounds (household_id, task_id, starts_on, completed_on) values ($1, $2, $3, $3)',
      [anaHousehold, id, doneOn],
    )
    await query('select public.undo_round($1, $2)', [id, doneOn])
    const { rows } = await query('select count(*)::int as count from public.task_rounds where task_id = $1', [id])
    return rows[0].count
  })
}

describe('US-63 · deshacer una vuelta, solo hasta 7 días después de hacerla', () => {
  it('una vuelta hecha hace 7 días se puede deshacer', async () => {
    expect(await undoBathroomDoneDaysAgo(7)).toBe(0)
  })

  it('una hecha hace 8 días, no: dice que ha cambiado (22023), como si se hubiera deshecho en otro dispositivo', async () => {
    const error = await undoBathroomDoneDaysAgo(8).catch((e: { code: string; message: string }) => e)
    expect(error).toMatchObject({ code: '22023', message: expect.stringMatching(/7 días/) })
  })

  it('la cancelación de una tarea se deshace sin plazo', async () => {
    const restored = await asUser(db, ana, async (query) => {
      const id = await taskId(query, 'Baño')
      await asAdmin(query, 'update public.tasks set created_on = $2, cancelled_on = $3 where id = $1', [
        id,
        await day(-40),
        await day(-30),
      ])
      await query('select public.restore_task($1)', [id])
      const { rows } = await query('select cancelled_on from public.tasks where id = $1', [id])
      return rows[0].cancelled_on
    })
    expect(restored).toBeNull()
  })
})
