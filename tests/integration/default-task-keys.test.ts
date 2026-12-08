import type pg from 'pg'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { asUser, connect, createUser, deleteUsers } from './helpers/database'

// US-52 · La app en inglés y en castellano (#85): las tareas por defecto y sus partes
// llevan una clave (default_key), para que la app las muestre en el idioma elegido.

let db: pg.Client
let ana: string
let household: string

beforeAll(async () => {
  db = connect()
  await db.connect()
  ana = await createUser(db)
  const { rows } = await db.query(
    'select household_id from public.household_members where user_id = $1',
    [ana],
  )
  household = rows[0].household_id
})

afterAll(async () => {
  await deleteUsers(db, [ana])
  await db.end()
})

const taskKeys = [
  { name: 'Superficies', default_key: 'surfaces' },
  { name: 'Baño', default_key: 'bathroom' },
  { name: 'Aspirar cosas de Cati', default_key: 'vacuum_cati' },
  { name: 'Cristales y espejos', default_key: 'windows_mirrors' },
  { name: 'Cepillar suelo', default_key: 'scrub_floor' },
  { name: 'Limpiar juntas', default_key: 'clean_grout' },
]
const partKeys = [
  { name: 'Cocina', default_key: 'kitchen' },
  { name: 'Salón', default_key: 'living_room' },
  { name: 'Dormitorio', default_key: 'bedroom' },
]

const tasksOf = async () =>
  (
    await db.query(
      'select name, default_key from public.tasks where household_id = $1 order by position',
      [household],
    )
  ).rows
const partsOf = async () =>
  (
    await db.query(
      'select name, default_key from public.task_parts where household_id = $1 order by position',
      [household],
    )
  ).rows

describe('US-52 · las tareas por defecto llevan su clave', () => {
  it('las de un hogar nuevo, y las partes de Superficies', async () => {
    expect(await tasksOf()).toEqual(taskKeys)
    expect(await partsOf()).toEqual(partKeys)
  })

  it('la app puede leer la clave', async () => {
    const rows = await asUser(db, ana, async (query) => {
      const { rows } = await query(
        `select default_key from public.tasks where household_id = $1 and name = 'Baño'`,
        [household],
      )
      return rows
    })
    expect(rows).toEqual([{ default_key: 'bathroom' }])
  })

  it('una tarea que añade el usuario no lleva clave, ni sus partes, aunque se llame igual', async () => {
    const saved = await asUser(db, ana, async (query) => {
      // Con la de por defecto cancelada: no puede haber dos tareas con el mismo nombre (US-54).
      await query('reset role')
      await query(
        `update public.tasks set cancelled_on = (now() at time zone 'Europe/Madrid')::date
         where household_id = $1 and name = 'Baño'`,
        [household],
      )
      await query('set local role authenticated')
      const { rows } = await query(
        `select public.create_task($1, 'Baño', 'one_off', null, null, '{Cocina}', '{100}') as id`,
        [household],
      )
      const task = await query('select default_key from public.tasks where id = $1', [rows[0].id])
      const parts = await query('select default_key from public.task_parts where task_id = $1', [
        rows[0].id,
      ])
      return { task: task.rows, parts: parts.rows }
    })
    expect(saved).toEqual({ task: [{ default_key: null }], parts: [{ default_key: null }] })
  })

  // El relleno de claves de los hogares que ya existían se ejecutó una vez, en su migración, y
  // después se quitó (migración …_drop_one_off_backfill_functions.sql).
  it('el relleno de claves ya no existe', async () => {
    const { rows } = await db.query(`select count(*)::int as total from pg_proc where proname = 'set_default_task_keys'`)
    expect(rows[0].total).toBe(0)
  })
})
