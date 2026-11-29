import type pg from 'pg'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { asUser, connect, createUser, deleteUsers } from './helpers/database'

// US-32 · Cancelar una tarea (#41): la función cancel_task, con sus reglas de seguridad.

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

const cancel = (query: Query, id: string) => query('select public.cancel_task($1)', [id])

describe('US-32 · cancelar una tarea', () => {
  it('cancelo una tarea de mi hogar: queda cancelada hoy, sin borrarse, con sus vueltas', async () => {
    const result = await asUser(db, ana, async (query) => {
      const id = await taskId(query, 'Baño')
      await query('insert into public.task_rounds (household_id, task_id, starts_on) values ($1, $2, (now() at time zone \'Europe/Madrid\')::date)', [anaHousehold, id])
      await cancel(query, id)
      const { rows } = await query(
        `select to_char(cancelled_on, 'YYYY-MM-DD') as cancelled_on,
                to_char((now() at time zone 'Europe/Madrid')::date, 'YYYY-MM-DD') as today,
                (select count(*)::int from public.task_rounds r where r.task_id = t.id) as rounds
         from public.tasks t where id = $1`,
        [id],
      )
      return rows[0]
    })
    expect(result.cancelled_on).toBe(result.today)
    expect(result.rounds).toBe(1)
  })

  it('su nombre queda libre para otra tarea', async () => {
    const tasks = await asUser(db, ana, async (query) => {
      await cancel(query, await taskId(query, 'Baño'))
      await query(`select public.create_task($1, 'Baño', 'interval', 3, null, '{}', '{}')`, [anaHousehold])
      const { rows } = await query(
        `select count(*) filter (where cancelled_on is null)::int as active, count(*)::int as all
         from public.tasks where household_id = $1 and name = 'Baño'`,
        [anaHousehold],
      )
      return rows[0]
    })
    expect(tasks).toEqual({ active: 1, all: 2 })
  })

  it('una tarea cancelada ya no se marca como hecha, ni entera ni por partes (aunque otro dispositivo no lo sepa)', async () => {
    await expect(
      asUser(db, ana, async (query) => {
        const id = await taskId(query, 'Baño')
        await cancel(query, id)
        await query(
          `insert into public.task_rounds (household_id, task_id, starts_on) values ($1, $2, (now() at time zone 'Europe/Madrid')::date)`,
          [anaHousehold, id],
        )
      }),
    ).rejects.toMatchObject({ code: '22023' })
    await expect(
      asUser(db, ana, async (query) => {
        const id = await taskId(query, 'Superficies')
        const part = (await query('select id from public.task_parts where task_id = $1 order by position limit 1', [id])).rows[0].id
        await cancel(query, id)
        await query(
          `insert into public.task_part_completions (household_id, task_id, part_id, starts_on, due_by)
           select $1, $2, $3, d - ((extract(dow from d)::int + 1) % 7), d - ((extract(dow from d)::int + 1) % 7) + 6
           from (select (now() at time zone 'Europe/Madrid')::date as d) as madrid`,
          [anaHousehold, id, part],
        )
      }),
    ).rejects.toMatchObject({ code: '22023' })
  })

  it('no se cancela dos veces, y una cancelada ya no se cambia', async () => {
    await expect(
      asUser(db, ana, async (query) => {
        const id = await taskId(query, 'Baño')
        await cancel(query, id)
        await cancel(query, id)
      }),
    ).rejects.toMatchObject({ code: '22023' })
    await expect(
      asUser(db, ana, async (query) => {
        const id = await taskId(query, 'Baño')
        await cancel(query, id)
        await query('select public.change_task_frequency($1, $2, null, null, null)', [id, 'weekend_weekly'])
      }),
    ).rejects.toMatchObject({ code: '22023' })
  })
})

describe('US-32 · deshacer la cancelación', () => {
  it('la tarea vuelve a estar como antes, sin cancelar', async () => {
    const cancelledOn = await asUser(db, ana, async (query) => {
      const id = await taskId(query, 'Baño')
      await cancel(query, id)
      await query('select public.restore_task($1)', [id])
      return (await query('select cancelled_on from public.tasks where id = $1', [id])).rows[0].cancelled_on
    })
    expect(cancelledOn).toBeNull()
  })

  it('no si no está cancelada, ni si ya hay otra tarea con su nombre', async () => {
    await expect(
      asUser(db, ana, async (query) => query('select public.restore_task($1)', [await taskId(query, 'Baño')])),
    ).rejects.toMatchObject({ code: '22023' })
    await expect(
      asUser(db, ana, async (query) => {
        const id = await taskId(query, 'Baño')
        await cancel(query, id)
        await query(`select public.create_task($1, 'Baño', 'interval', 3, null, '{}', '{}')`, [anaHousehold])
        await query('select public.restore_task($1)', [id])
      }),
    ).rejects.toMatchObject({ code: '23505' })
  })

  it('nadie deshace la cancelación de una tarea de otro hogar', async () => {
    const id = (await db.query('select id from public.tasks where household_id = $1 and name = $2', [anaHousehold, 'Baño'])).rows[0].id
    await db.query(`update public.tasks set cancelled_on = (now() at time zone 'Europe/Madrid')::date where id = $1`, [id])
    try {
      await expect(asUser(db, bruno, (query) => query('select public.restore_task($1)', [id]))).rejects.toMatchObject({ code: '42501' })
      await expect(asUser(db, null, (query) => query('select public.restore_task($1)', [id]))).rejects.toMatchObject({ code: '42501' })
      const { rows } = await db.query('select cancelled_on from public.tasks where id = $1', [id])
      expect(rows[0].cancelled_on).not.toBeNull()
    } finally {
      await db.query('update public.tasks set cancelled_on = null where id = $1', [id])
    }
  })
})

describe('US-32 · seguridad', () => {
  it('nadie cancela una tarea de otro hogar, y sin sesión tampoco', async () => {
    const id = (await db.query('select id from public.tasks where household_id = $1 and name = $2', [anaHousehold, 'Baño'])).rows[0].id
    await expect(asUser(db, bruno, (query) => cancel(query, id))).rejects.toMatchObject({ code: '42501' })
    await expect(asUser(db, null, (query) => cancel(query, id))).rejects.toMatchObject({ code: '42501' })
    const { rows } = await db.query('select cancelled_on from public.tasks where id = $1', [id])
    expect(rows[0].cancelled_on).toBeNull()
  })

  it('la app no puede cancelar directamente en la tabla', async () => {
    await expect(
      asUser(db, ana, async (query) => {
        await query(`update public.tasks set cancelled_on = (now() at time zone 'Europe/Madrid')::date where household_id = $1`, [anaHousehold])
      }),
    ).rejects.toMatchObject({ message: expect.stringContaining('permission denied') })
  })
})
