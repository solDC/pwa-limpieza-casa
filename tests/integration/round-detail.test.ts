import pg from 'pg'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { asUser, connect, createUser, deleteUsers } from './helpers/database'

// US-58 · Detalle de cada vuelta en el histórico (#115): el nombre y el peso de antes de cada
// parte (task_part_periods) y para cuándo era cada vuelta (task_rounds.due_on), con sus
// reglas de seguridad.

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

async function madridDay(offset: number): Promise<string> {
  const { rows } = await db.query(
    `select to_char((now() at time zone 'Europe/Madrid')::date + $1::int, 'YYYY-MM-DD') as day`,
    [offset],
  )
  return rows[0].day
}

/** «Superficies», de las tareas por defecto de Ana, con sus partes (Cocina, Salón, Dormitorio). */
async function surfaces(query: Query) {
  const { rows } = await query(`select id from public.tasks where household_id = $1 and name = 'Superficies'`, [
    anaHousehold,
  ])
  const parts = await query('select id from public.task_parts where task_id = $1 order by position', [rows[0].id])
  return { id: rows[0].id as string, parts: parts.rows.map((row) => row.id as string) }
}

const periodsOf = (query: Query, taskId: string) =>
  query(
    `select part_id, name, default_key, weight, to_char(ends_on, 'YYYY-MM-DD') as ends_on
     from public.task_part_periods where task_id = $1 order by name`,
    [taskId],
  ).then((result) => result.rows)

const dueOnOf = (query: Query, taskId: string) =>
  query(`select to_char(due_on, 'YYYY-MM-DD') as due_on from public.task_rounds where task_id = $1`, [taskId]).then(
    (result) => result.rows[0].due_on as string | null,
  )

describe('US-58 · el nombre y el peso de antes de las partes', () => {
  it('al renombrar una parte, guarda el nombre y la clave que tenía, hasta hoy', async () => {
    const today = await madridDay(0)
    const periods = await asUser(db, ana, async (query) => {
      const task = await surfaces(query)
      await query('select public.rename_task($1, null, $2, $3)', [task.id, [task.parts[0]], ['Cocina y despensa']])
      return { periods: await periodsOf(query, task.id), kitchen: task.parts[0] }
    })
    expect(periods.periods).toEqual([
      { part_id: periods.kitchen, name: 'Cocina', default_key: 'kitchen', weight: expect.any(Number), ends_on: today },
    ])
  })

  it('al cambiar los pesos, guarda el de antes solo de las partes que cambian', async () => {
    const periods = await asUser(db, ana, async (query) => {
      const task = await surfaces(query)
      // Cocina 50 → 25 y Salón 25 → 50; Dormitorio sigue en 25.
      await query('select public.set_task_parts($1, $2, $2, $3, null, null, null, null)', [
        task.id,
        task.parts,
        [25, 50, 25],
      ])
      return periodsOf(query, task.id)
    })
    expect(periods.map((row) => [row.name, row.weight])).toEqual([
      ['Cocina', 50],
      ['Salón', 25],
    ])
  })

  it('si se cambia dos veces el mismo día, conserva lo de antes del primer cambio', async () => {
    const periods = await asUser(db, ana, async (query) => {
      const task = await surfaces(query)
      await query('select public.rename_task($1, null, $2, $3)', [task.id, [task.parts[0]], ['Cocina 2']])
      await query('select public.rename_task($1, null, $2, $3)', [task.id, [task.parts[0]], ['Cocina 3']])
      return periodsOf(query, task.id)
    })
    expect(periods.map((row) => row.name)).toEqual(['Cocina'])
  })

  it('la app no puede escribir en la tabla', async () => {
    await expect(
      asUser(db, ana, async (query) => {
        const task = await surfaces(query)
        await query(
          `insert into public.task_part_periods (household_id, task_id, part_id, name, weight, ends_on)
           values ($1, $2, $3, 'Otra', 10, current_date)`,
          [anaHousehold, task.id, task.parts[0]],
        )
      }),
    ).rejects.toThrow(/permission denied/)
  })

  it('un usuario no ve lo de las partes de otro hogar', async () => {
    const seen = await asUser(db, ana, async (query) => {
      const task = await surfaces(query)
      await query('select public.rename_task($1, null, $2, $3)', [task.id, [task.parts[0]], ['Cocina 2']])
      // Bruno, en la misma transacción.
      await query(`select set_config('request.jwt.claims', $1, true)`, [
        JSON.stringify({ sub: bruno, role: 'authenticated' }),
      ])
      const { rows } = await query('select count(*)::int as count from public.task_part_periods where task_id = $1', [
        task.id,
      ])
      return rows[0].count
    })
    expect(seen).toBe(0)
  })

  it('sin sesión no se puede leer', async () => {
    await expect(
      asUser(db, null, (query) => query('select * from public.task_part_periods')),
    ).rejects.toThrow(/permission denied/)
  })
})

describe('US-58 · para cuándo era cada vuelta', () => {
  it('una de cada N días, el día elegido para la próxima vez (US-41)', async () => {
    const today = await madridDay(0)
    const tomorrow = await madridDay(1)
    const dueOn = await asUser(db, ana, async (query) => {
      const { rows } = await query(`select public.create_task($1, 'Regar', 'interval', 7) as id`, [anaHousehold])
      await query('select public.set_task_next_due_on($1, $2)', [rows[0].id, tomorrow])
      await query('insert into public.task_rounds (household_id, task_id, starts_on) values ($1, $2, $3)', [
        anaHousehold,
        rows[0].id,
        today,
      ])
      return dueOnOf(query, rows[0].id)
    })
    expect(dueOn).toBe(tomorrow)
  })

  it('una de cada N días sin día elegido, el día en que tocaba', async () => {
    const today = await madridDay(0)
    const dueOn = await asUser(db, ana, async (query) => {
      const { rows } = await query(`select public.create_task($1, 'Regar', 'interval', 7) as id`, [anaHousehold])
      await query('insert into public.task_rounds (household_id, task_id, starts_on) values ($1, $2, $3)', [
        anaHousehold,
        rows[0].id,
        today,
      ])
      return dueOnOf(query, rows[0].id)
    })
    expect(dueOn).toBe(today)
  })

  it('una puntual, su fecha; sin fecha, vacío', async () => {
    const nextWeek = await madridDay(7)
    const result = await asUser(db, ana, async (query) => {
      const dated = await query(
        `select public.create_task($1, 'Pintar', 'one_off', null, null, '{}', '{}', $2) as id`,
        [anaHousehold, nextWeek],
      )
      const undated = await query(`select public.create_task($1, 'Ordenar', 'one_off') as id`, [anaHousehold])
      for (const id of [dated.rows[0].id, undated.rows[0].id]) {
        await query('insert into public.task_rounds (household_id, task_id) values ($1, $2)', [anaHousehold, id])
      }
      return [await dueOnOf(query, dated.rows[0].id), await dueOnOf(query, undated.rows[0].id)]
    })
    expect(result).toEqual([nextWeek, null])
  })

  it('la app no puede elegirlo: lo pone la base de datos', async () => {
    await expect(
      asUser(db, ana, async (query) => {
        const { rows } = await query(`select public.create_task($1, 'Ordenar', 'one_off') as id`, [anaHousehold])
        await query('insert into public.task_rounds (household_id, task_id, due_on) values ($1, $2, current_date)', [
          anaHousehold,
          rows[0].id,
        ])
      }),
    ).rejects.toThrow(/permission denied/)
  })
})

describe('US-58 · las partes hechas con su vuelta (history_part_completions)', () => {
  it('da cada parte hecha con el día en que se completó su vuelta y el día en que se quitó la parte', async () => {
    const today = await madridDay(0)
    const rows = await asUser(db, ana, async (query) => {
      const { rows: created } = await query(
        `select public.create_task($1, 'Horno', 'one_off', null, null, '{Puerta,Bandejas}', '{50,50}') as id`,
        [anaHousehold],
      )
      const id = created[0].id
      const parts = await query('select id from public.task_parts where task_id = $1 order by position', [id])
      // Marcar las dos partes termina la vuelta (sin fecha, la de una puntual).
      for (const part of parts.rows) {
        await query('insert into public.task_part_completions (household_id, task_id, part_id) values ($1, $2, $3)', [
          anaHousehold,
          id,
          part.id,
        ])
      }
      const { rows } = await query(
        `select weight, archived_on, to_char(round_completed_on, 'YYYY-MM-DD') as round_completed_on
         from public.history_part_completions where task_id = $1`,
        [id],
      )
      return rows
    })
    expect(rows).toEqual([
      { weight: 50, archived_on: null, round_completed_on: today },
      { weight: 50, archived_on: null, round_completed_on: today },
    ])
  })

  it('US-59 · da también el día en que se hizo cada parte', async () => {
    const [today, twoDaysAgo] = [await madridDay(0), await madridDay(-2)]
    const rows = await asUser(db, ana, async (query) => {
      const { rows: created } = await query(
        `select public.create_task($1, 'Nevera', 'one_off', null, null, '{Estantes,Puerta}', '{50,50}') as id`,
        [anaHousehold],
      )
      const id = created[0].id
      const { rows: parts } = await query('select id from public.task_parts where task_id = $1 order by position', [id])
      // Creada hace una semana (como administrador, en la misma transacción), para poder marcar
      // una parte hace 2 días.
      await query('reset role')
      await query(`update public.tasks set created_on = (now() at time zone 'Europe/Madrid')::date - 7 where id = $1`, [id])
      await query('set local role authenticated')
      await query('select public.complete_parts_on($1, null, null, $2::uuid[], $3)', [id, [parts[0].id], twoDaysAgo])
      await query('insert into public.task_part_completions (household_id, task_id, part_id) values ($1, $2, $3)', [
        anaHousehold,
        id,
        parts[1].id,
      ])
      const { rows } = await query(
        `select to_char(completed_on, 'YYYY-MM-DD') as completed_on, to_char(round_completed_on, 'YYYY-MM-DD') as round_completed_on
         from public.history_part_completions where task_id = $1 order by completed_on`,
        [id],
      )
      return rows
    })
    expect(rows).toEqual([
      { completed_on: twoDaysAgo, round_completed_on: today },
      { completed_on: today, round_completed_on: today },
    ])
  })

  it('una parte hecha de una vuelta sin terminar, sin día de la vuelta', async () => {
    const rows = await asUser(db, ana, async (query) => {
      const task = await surfaces(query)
      const { rows: weekend } = await query(
        `select d - ((extract(dow from d)::int + 1) % 7) as saturday
         from (select (now() at time zone 'Europe/Madrid')::date as d) as madrid`,
      )
      await query(
        'insert into public.task_part_completions (household_id, task_id, part_id, starts_on, due_by) values ($1, $2, $3, $4, $4::date + 6)',
        [anaHousehold, task.id, task.parts[0], weekend[0].saturday],
      )
      const { rows } = await query('select round_completed_on from public.history_part_completions where task_id = $1', [
        task.id,
      ])
      return rows
    })
    expect(rows).toEqual([{ round_completed_on: null }])
  })

  it('un usuario no ve las de otro hogar', async () => {
    const seen = await asUser(db, ana, async (query) => {
      const { rows: created } = await query(
        `select public.create_task($1, 'Horno', 'one_off', null, null, '{Puerta,Bandejas}', '{50,50}') as id`,
        [anaHousehold],
      )
      const parts = await query('select id from public.task_parts where task_id = $1', [created[0].id])
      await query('insert into public.task_part_completions (household_id, task_id, part_id) values ($1, $2, $3)', [
        anaHousehold,
        created[0].id,
        parts.rows[0].id,
      ])
      await query(`select set_config('request.jwt.claims', $1, true)`, [
        JSON.stringify({ sub: bruno, role: 'authenticated' }),
      ])
      const { rows } = await query('select count(*)::int as count from public.history_part_completions where task_id = $1', [
        created[0].id,
      ])
      return rows[0].count
    })
    expect(seen).toBe(0)
  })

  it('sin sesión no se puede leer, y la app solo puede leerla', async () => {
    await expect(asUser(db, null, (query) => query('select * from public.history_part_completions'))).rejects.toThrow(
      /permission denied/,
    )
    const { rows } = await db.query(
      `select has_table_privilege('authenticated', 'public.history_part_completions', 'INSERT, UPDATE, DELETE') as can_write,
              has_table_privilege('authenticated', 'public.history_part_completions', 'SELECT') as can_read`,
    )
    expect(rows[0]).toEqual({ can_write: false, can_read: true })
  })

  it('una vuelta de fin de semana completada da su día', async () => {
    const today = await madridDay(0)
    const rows = await asUser(db, ana, async (query) => {
      const task = await surfaces(query)
      const { rows: weekend } = await query(
        `select to_char(d - ((extract(dow from d)::int + 1) % 7), 'YYYY-MM-DD') as saturday
         from (select (now() at time zone 'Europe/Madrid')::date as d) as madrid`,
      )
      const saturday = weekend[0].saturday
      // Las tres partes: la última termina la vuelta, hoy.
      for (const partId of task.parts) {
        await query(
          'insert into public.task_part_completions (household_id, task_id, part_id, starts_on, due_by) values ($1, $2, $3, $4, $4::date + 6)',
          [anaHousehold, task.id, partId, saturday],
        )
      }
      const { rows } = await query(
        `select distinct to_char(round_completed_on, 'YYYY-MM-DD') as round_completed_on
         from public.history_part_completions where task_id = $1`,
        [task.id],
      )
      return rows
    })
    expect(rows).toEqual([{ round_completed_on: today }])
  })
})
