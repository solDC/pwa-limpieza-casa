import pg from 'pg'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { asUser, connect, createUser, deleteUsers } from './helpers/database'

// US-53 · Cambiar cada cuánto toca una tarea (#93): la columna tasks.frequency_changed_on,
// la tabla task_frequency_periods y la función change_task_frequency, con sus reglas de
// seguridad. Las fechas, relativas a hoy en Madrid (como la base de datos).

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

/** Hoy en Madrid más `days` días, en 'YYYY-MM-DD'. */
async function day(days = 0): Promise<string> {
  const { rows } = await db.query(
    `select to_char((now() at time zone 'Europe/Madrid')::date + $1::int, 'YYYY-MM-DD') as day`,
    [days],
  )
  return rows[0].day
}

/** El sábado del finde actual (si hoy es sábado o domingo) o del siguiente, más `weeks` semanas. */
async function saturday(weeks = 0): Promise<string> {
  const { rows } = await db.query(
    `select to_char(d - ((extract(isodow from d)::int + 1) % 7) + 7 * (case when extract(isodow from d) in (6, 7) then 0 else 1 end) + 7 * $1::int, 'YYYY-MM-DD') as day
     from (select (now() at time zone 'Europe/Madrid')::date as d) as today`,
    [weeks],
  )
  return rows[0].day
}

/** El sábado del finde siguiente al de esta semana. */
async function saturday1(): Promise<string> {
  const { rows } = await db.query(
    `select to_char(d - ((extract(isodow from d)::int + 1) % 7) + 7, 'YYYY-MM-DD') as day
     from (select (now() at time zone 'Europe/Madrid')::date as d) as today`,
  )
  return rows[0].day
}

/** El mayor de `a` y `b` más `days` días. */
async function maxDay(a: string, b: string, days: number): Promise<string> {
  const { rows } = await db.query(`select to_char(greatest($1::date, $2::date + $3::int), 'YYYY-MM-DD') as day`, [a, b, days])
  return rows[0].day
}

async function taskId(query: Query, name: string): Promise<string> {
  const { rows } = await query('select id from public.tasks where household_id = $1 and name = $2', [anaHousehold, name])
  return rows[0].id
}

async function frequencyOf(query: Query, id: string) {
  const { rows } = await query(
    `select frequency, interval_days, to_char(biweekly_start_on, 'YYYY-MM-DD') as biweekly_start_on,
       to_char(weekly_start_on, 'YYYY-MM-DD') as weekly_start_on, to_char(due_on, 'YYYY-MM-DD') as due_on,
       to_char(next_due_on, 'YYYY-MM-DD') as next_due_on,
       to_char(frequency_changed_on, 'YYYY-MM-DD') as frequency_changed_on
     from public.tasks where id = $1`,
    [id],
  )
  return rows[0]
}

const change = (
  query: Query,
  id: string,
  frequency: string,
  options: { days?: number; biweekly?: string; dueOn?: string; roundStartsOn?: string } = {},
) =>
  query('select public.change_task_frequency($1, $2, $3, $4, $5, $6) as saved', [
    id,
    frequency,
    options.days ?? null,
    options.biweekly ?? null,
    options.dueOn ?? null,
    options.roundStartsOn ?? null,
  ])

/** El sábado de esta semana (de sábado a viernes), más `days` días. */
async function weekStart(days = 0): Promise<string> {
  const { rows } = await db.query(
    `select to_char(d - ((extract(isodow from d)::int + 1) % 7) + $1::int, 'YYYY-MM-DD') as day
     from (select (now() at time zone 'Europe/Madrid')::date as d) as today`,
    [days],
  )
  return rows[0].day
}

async function completionsOf(query: Query, id: string) {
  const { rows } = await query(
    `select to_char(starts_on, 'YYYY-MM-DD') as starts_on, to_char(due_by, 'YYYY-MM-DD') as due_by
     from public.task_part_completions where task_id = $1 order by completed_on, created_at`,
    [id],
  )
  return rows
}

/**
 * Superficies (semanal), creada hace un mes, con la cocina hecha hoy en la vuelta de esta
 * semana (desde el sábado): a medias.
 */
async function halfDoneThisWeek(query: Query): Promise<string> {
  const id = await taskId(query, 'Superficies')
  const { rows } = await query('select id from public.task_parts where task_id = $1 order by position', [id])
  await asAdmin(query, `update public.tasks set created_on = created_on - 30 where id = $1`, [id])
  await asAdmin(
    query,
    `insert into public.task_part_completions (household_id, task_id, part_id, starts_on, due_by)
     values ($1, $2, $3, $4, $5)`,
    [anaHousehold, id, rows[0].id, await weekStart(), await weekStart(6)],
  )
  return id
}

/** Como administrador, dentro de asUser: lo que la app no puede hacer (fechas pasadas). */
async function asAdmin(query: Query, sql: string, params: unknown[]) {
  await query('reset role')
  await query(sql, params)
  await query('set local role authenticated')
}

describe('US-53 · cambiar la frecuencia', () => {
  it('de cada N días a semanal: cuenta desde hoy, sin lo de antes, y guarda la frecuencia de antes', async () => {
    const today = await day()
    const saved = await asUser(db, ana, async (query) => {
      const id = await taskId(query, 'Baño')
      await change(query, id, 'weekend_weekly')
      const { rows } = await query(
        `select frequency, interval_days, to_char(ends_on, 'YYYY-MM-DD') as ends_on from public.task_frequency_periods where task_id = $1`,
        [id],
      )
      return { task: await frequencyOf(query, id), periods: rows }
    })
    expect(saved.task).toEqual({
      frequency: 'weekend_weekly',
      interval_days: null,
      biweekly_start_on: null,
      weekly_start_on: null,
      due_on: null,
      next_due_on: null,
      frequency_changed_on: today,
    })
    expect(saved.periods).toEqual([{ frequency: 'interval', interval_days: 3, ends_on: today }])
  })

  it('a cada N días sin haberla hecho nunca: toca desde hoy', async () => {
    const today = await day()
    const task = await asUser(db, ana, async (query) => {
      const id = await taskId(query, 'Superficies')
      await change(query, id, 'interval', { days: 5 })
      return frequencyOf(query, id)
    })
    expect(task).toMatchObject({ frequency: 'interval', interval_days: 5, next_due_on: null, frequency_changed_on: today })
  })

  it('a cada N días, si la próxima desde la última vez ya ha pasado, toca hoy; si no, no se toca', async () => {
    const today = await day()
    const saved = await asUser(db, ana, async (query) => {
      const id = await taskId(query, 'Baño')
      await asAdmin(query, `insert into public.task_rounds (household_id, task_id, starts_on, completed_on) values ($1, $2, $3, $3)`, [
        anaHousehold,
        id,
        await day(-10),
      ])
      await change(query, id, 'interval', { days: 7 })
      const late = await frequencyOf(query, id)
      await change(query, id, 'interval', { days: 30 })
      return { late, onTime: await frequencyOf(query, id) }
    })
    expect(saved.late).toMatchObject({ interval_days: 7, next_due_on: today })
    expect(saved.onTime).toMatchObject({ interval_days: 30, next_due_on: null })
  })

  it('a cada 15 días, con el primer finde: el actual o uno posterior, y en sábado', async () => {
    const first = await saturday(1)
    const task = await asUser(db, ana, async (query) => {
      const id = await taskId(query, 'Baño')
      await change(query, id, 'weekend_biweekly', { biweekly: first })
      return frequencyOf(query, id)
    })
    expect(task).toMatchObject({ frequency: 'weekend_biweekly', biweekly_start_on: first, interval_days: null })

    const lastWeek = await saturday(-2)
    await expect(
      asUser(db, ana, async (query) => change(query, await taskId(query, 'Baño'), 'weekend_biweekly', { biweekly: lastWeek })),
    ).rejects.toMatchObject({ code: '23514' })
    const friday = await day(0).then(() => saturday(1)).then(async (sat) => {
      const { rows } = await db.query(`select to_char($1::date - 1, 'YYYY-MM-DD') as d`, [sat])
      return rows[0].d as string
    })
    await expect(
      asUser(db, ana, async (query) => change(query, await taskId(query, 'Baño'), 'weekend_biweekly', { biweekly: friday })),
    ).rejects.toMatchObject({ code: '22023' })
  })

  it('a puntual, con fecha o sin ella; la fecha, hoy o un día futuro', async () => {
    const tomorrow = await day(1)
    const task = await asUser(db, ana, async (query) => {
      const id = await taskId(query, 'Baño')
      await change(query, id, 'one_off', { dueOn: tomorrow })
      return frequencyOf(query, id)
    })
    expect(task).toMatchObject({ frequency: 'one_off', due_on: tomorrow, interval_days: null })

    const yesterday = await day(-1)
    await expect(
      asUser(db, ana, async (query) => change(query, await taskId(query, 'Baño'), 'one_off', { dueOn: yesterday })),
    ).rejects.toMatchObject({ code: '23514' })
  })

  it('quita lo de la frecuencia de antes: el finde al que se movió una semanal', async () => {
    const nextWeek = await saturday(1)
    const task = await asUser(db, ana, async (query) => {
      const id = await taskId(query, 'Superficies')
      await query('select public.move_weekend_task($1, $2)', [id, nextWeek])
      await change(query, id, 'weekend_biweekly', { biweekly: nextWeek })
      return frequencyOf(query, id)
    })
    expect(task).toMatchObject({ frequency: 'weekend_biweekly', weekly_start_on: null })
  })

  it('con la vuelta de esta semana a medias, a semanal o cada 15 días desde este finde: sigue, con sus partes hechas', async () => {
    const saturday = await weekStart()
    const friday = await weekStart(6)
    const saved = await asUser(db, ana, async (query) => {
      const id = await halfDoneThisWeek(query)
      // Este finde vale como primero, aunque ya haya pasado (hoy puede ser entre semana).
      const { rows } = await change(query, id, 'weekend_biweekly', { biweekly: saturday, roundStartsOn: saturday })
      return { result: rows[0].saved, task: await frequencyOf(query, id), parts: await completionsOf(query, id) }
    })
    expect(saved.result).toMatchObject({ carried: true, round_starts_on: saturday, frequency_changed_on: saturday })
    expect(saved.task).toMatchObject({ frequency: 'weekend_biweekly', biweekly_start_on: saturday })
    expect(saved.parts).toEqual([{ starts_on: saturday, due_by: friday }])
  })

  it('con la vuelta a medias, a cada N días: sigue, con sus partes hechas, desde cuando toca', async () => {
    const today = await day()
    const saved = await asUser(db, ana, async (query) => {
      const id = await halfDoneThisWeek(query)
      const { rows } = await change(query, id, 'interval', { days: 7, roundStartsOn: await weekStart() })
      return { result: rows[0].saved, task: await frequencyOf(query, id), parts: await completionsOf(query, id) }
    })
    // Nunca se ha hecho: toca desde hoy, y la vuelta de hoy se queda con la cocina.
    expect(saved.result).toMatchObject({ carried: true, round_starts_on: today, frequency_changed_on: today })
    expect(saved.parts).toEqual([{ starts_on: today, due_by: null }])
  })

  it('con la vuelta a medias, a puntual: sigue, con sus partes hechas, en su vuelta sin fecha', async () => {
    const saved = await asUser(db, ana, async (query) => {
      const id = await halfDoneThisWeek(query)
      const { rows } = await change(query, id, 'one_off', { roundStartsOn: await weekStart() })
      return { result: rows[0].saved, parts: await completionsOf(query, id) }
    })
    expect(saved.result).toMatchObject({ carried: true, round_starts_on: null })
    expect(saved.parts).toEqual([{ starts_on: null, due_by: null }])
  })

  it('a cada 15 días desde un finde posterior: como moverla, las partes se quedan en la vuelta de antes', async () => {
    const saturday = await weekStart()
    const later = await saturday1()
    const saved = await asUser(db, ana, async (query) => {
      const id = await halfDoneThisWeek(query)
      const { rows } = await change(query, id, 'weekend_biweekly', { biweekly: later, roundStartsOn: saturday })
      return { result: rows[0].saved, parts: await completionsOf(query, id) }
    })
    expect(saved.result).toMatchObject({ carried: false, frequency_changed_on: await maxDay(await day(), saturday, 2) })
    expect(saved.parts).toEqual([{ starts_on: saturday, due_by: await weekStart(6) }])
  })

  it('a fin de semana, si las partes se hicieron antes de este finde: la vuelta nueva empieza después, sin ellas', async () => {
    const [today, eightDaysAgo] = [await day(), await day(-8)]
    const saved = await asUser(db, ana, async (query) => {
      const { rows } = await query(
        `select public.create_task($1, 'Horno', 'interval', 10, null, '{Puerta,Bandejas}', '{50,50}') as id`,
        [anaHousehold],
      )
      const id: string = rows[0].id
      const parts = await query('select id from public.task_parts where task_id = $1 order by position', [id])
      await asAdmin(query, `update public.tasks set created_on = $2 where id = $1`, [id, eightDaysAgo])
      await asAdmin(
        query,
        `insert into public.task_part_completions (household_id, task_id, part_id, starts_on, due_by, completed_on)
         values ($1, $2, $3, $4, null, $4)`,
        [anaHousehold, id, parts.rows[0].id, eightDaysAgo],
      )
      const result = await change(query, id, 'weekend_weekly', { roundStartsOn: eightDaysAgo })
      return { result: result.rows[0].saved, parts: await completionsOf(query, id) }
    })
    expect(saved.result).toMatchObject({ carried: false, frequency_changed_on: today })
    expect(saved.parts).toEqual([{ starts_on: eightDaysAgo, due_by: null }])
  })

  it('a fin de semana, si una de las partes ya está hecha en la vuelta de este finde (de otro cambio): no pasan, y no falla', async () => {
    const [saturday, tomorrow] = [await weekStart(), await day(1)]
    const saved = await asUser(db, ana, async (query) => {
      const id = await taskId(query, 'Superficies')
      const { rows } = await query('select id from public.task_parts where task_id = $1 order by position', [id])
      await asAdmin(query, `update public.tasks set frequency = 'interval', interval_days = 3, created_on = created_on - 30 where id = $1`, [id])
      // La cocina se quedó en la vuelta de este finde (se movió a otro finde y luego cambió a
      // cada 3 días); ahora, la cocina otra vez, hoy, en la vuelta de cada 3 días que empieza mañana.
      await asAdmin(
        query,
        `insert into public.task_part_completions (household_id, task_id, part_id, starts_on, due_by)
         values ($1, $2, $3, $4, $5), ($1, $2, $3, $6, null)`,
        [anaHousehold, id, rows[0].id, saturday, await weekStart(6), tomorrow],
      )
      const result = await change(query, id, 'weekend_weekly', { roundStartsOn: tomorrow })
      return { result: result.rows[0].saved, parts: await completionsOf(query, id) }
    })
    expect(saved.result).toMatchObject({ carried: false })
    expect(saved.parts.map((part: { starts_on: string }) => part.starts_on).sort()).toEqual([saturday, tomorrow].sort())
  })

  it('a cada 15 días, el finde de esta semana vale como primero aunque ya haya pasado (es la vuelta de ahora)', async () => {
    const saturday = await weekStart()
    const task = await asUser(db, ana, async (query) => {
      const id = await taskId(query, 'Baño')
      await change(query, id, 'weekend_biweekly', { biweekly: saturday })
      return frequencyOf(query, id)
    })
    expect(task).toMatchObject({ frequency: 'weekend_biweekly', biweekly_start_on: saturday })
  })

  it('de puntual a otra frecuencia: dice el día de la última vez, para que la app la ponga al día', async () => {
    const twoDaysAgo = await day(-2)
    const saved = await asUser(db, ana, async (query) => {
      const id = await taskId(query, 'Baño')
      await asAdmin(query, `insert into public.task_rounds (household_id, task_id, starts_on, completed_on) values ($1, $2, $3, $3)`, [
        anaHousehold,
        id,
        twoDaysAgo,
      ])
      await change(query, id, 'one_off')
      const { rows } = await change(query, id, 'interval', { days: 10 })
      return rows[0].saved
    })
    expect(saved).toMatchObject({ last_completed_on: twoDaysAgo })
  })

  it('sin decir la vuelta (la versión anterior de la app), la busca: la última con partes hechas sin terminar', async () => {
    const today = await day()
    const saved = await asUser(db, ana, async (query) => {
      const id = await halfDoneThisWeek(query)
      const { rows } = await change(query, id, 'interval', { days: 3 })
      return { result: rows[0].saved, parts: await completionsOf(query, id) }
    })
    expect(saved.result).toMatchObject({ carried: true, round_starts_on: today })
    expect(saved.parts).toEqual([{ starts_on: today, due_by: null }])
  })

  it('no admite la misma frecuencia, ni que falte o sobre lo que pide cada una', async () => {
    const bad: [string, { days?: number; biweekly?: string; dueOn?: string }][] = [
      ['interval', { days: 3 }], // Baño ya es cada 3 días
      ['interval', {}],
      ['weekend_weekly', { days: 3 }],
      ['one_off', { days: 3 }],
      ['weekend_biweekly', {}],
      ['monthly', {}],
    ]
    for (const [frequency, options] of bad) {
      await expect(
        asUser(db, ana, async (query) => change(query, await taskId(query, 'Baño'), frequency, options)),
      ).rejects.toMatchObject({ code: '22023' })
    }
    await expect(
      asUser(db, ana, async (query) => change(query, await taskId(query, 'Baño'), 'interval', { days: 400 })),
    ).rejects.toMatchObject({ code: '23514' })
  })

  it('una tarea hecha con otra frecuencia y pasada a puntual sigue bloqueando su nombre (está en la lista)', async () => {
    await expect(
      asUser(db, ana, async (query) => {
        const id = await taskId(query, 'Baño')
        await asAdmin(query, `insert into public.task_rounds (household_id, task_id, starts_on, completed_on) values ($1, $2, $3, $3)`, [
          anaHousehold,
          id,
          await day(-2),
        ])
        await change(query, id, 'one_off')
        await query(`select public.create_task($1, 'baño', 'one_off', null, null, '{}', '{}')`, [anaHousehold])
      }),
    ).rejects.toMatchObject({ code: '23505' })
  })

  it('no se cambia una puntual ya hecha (ya no está en la lista)', async () => {
    await expect(
      asUser(db, ana, async (query) => {
        const id = await taskId(query, 'Cepillar suelo')
        await query('insert into public.task_rounds (household_id, task_id) values ($1, $2)', [anaHousehold, id])
        await change(query, id, 'weekend_weekly')
      }),
    ).rejects.toMatchObject({ code: '22023' })
  })

  it('no se vuelve a puntual si se quedaron partes hechas como puntual: la vuelta nueva se quedaría con ellas', async () => {
    await expect(
      asUser(db, ana, async (query) => {
        const { rows } = await query(
          `select public.create_task($1, 'Horno', 'one_off', null, null, '{Puerta,Bandejas}', '{50,50}') as id`,
          [anaHousehold],
        )
        const id: string = rows[0].id
        const parts = await query('select id from public.task_parts where task_id = $1 order by position', [id])
        // La puerta, hecha hace 8 días: no pasa a la vuelta de este finde al pasarla a semanal.
        await asAdmin(query, `update public.tasks set created_on = created_on - 10 where id = $1`, [id])
        await asAdmin(
          query,
          `insert into public.task_part_completions (household_id, task_id, part_id, starts_on, due_by, completed_on)
           values ($1, $2, $3, null, null, (now() at time zone 'Europe/Madrid')::date - 8)`,
          [anaHousehold, id, parts.rows[0].id],
        )
        await change(query, id, 'weekend_weekly')
        await change(query, id, 'one_off')
      }),
    ).rejects.toMatchObject({ code: '22023' })
  })

  it('no en una tarea cancelada', async () => {
    await expect(
      asUser(db, ana, async (query) => {
        const id = await taskId(query, 'Baño')
        await asAdmin(query, 'update public.tasks set cancelled_on = created_on where id = $1', [id])
        await change(query, id, 'weekend_weekly')
      }),
    ).rejects.toMatchObject({ code: '22023' })
  })
})

describe('US-53 · seguridad', () => {
  it('nadie puede cambiar la frecuencia de una tarea de otro hogar', async () => {
    const id = await asUser(db, ana, (query) => taskId(query, 'Baño'))
    await expect(asUser(db, bruno, (query) => change(query, id, 'weekend_weekly'))).rejects.toMatchObject({
      code: '42501',
    })
  })

  it('sin sesión no se puede cambiar', async () => {
    const id = await asUser(db, ana, (query) => taskId(query, 'Baño'))
    await expect(asUser(db, null, (query) => change(query, id, 'weekend_weekly'))).rejects.toMatchObject({
      code: '42501',
    })
  })

  it('la app no puede cambiar la frecuencia ni frequency_changed_on directamente en la tabla', async () => {
    await expect(
      asUser(db, ana, async (query) => {
        const id = await taskId(query, 'Baño')
        await query(`update public.tasks set frequency_changed_on = created_on where id = $1`, [id])
      }),
    ).rejects.toMatchObject({ code: '42501' })
  })

  it('cada uno ve solo las frecuencias de antes de su hogar, y nadie las escribe directamente', async () => {
    const seen = await asUser(db, ana, async (query) => {
      await change(query, await taskId(query, 'Baño'), 'weekend_weekly')
      const mine = await query('select count(*)::int as count from public.task_frequency_periods')
      return mine.rows[0].count
    })
    expect(seen).toBe(1)

    // Lo guarda Ana de verdad (fuera de asUser) para ver si Bruno lo ve.
    await db.query('begin')
    try {
      const { rows } = await db.query(`select id from public.tasks where household_id = $1 and name = 'Baño'`, [anaHousehold])
      await db.query(
        `insert into public.task_frequency_periods (household_id, task_id, frequency, interval_days, starts_on, ends_on)
         values ($1, $2, 'interval', 3, current_date, current_date)`,
        [anaHousehold, rows[0].id],
      )
      await db.query('set local role authenticated')
      await db.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify({ sub: bruno, role: 'authenticated' })])
      const others = await db.query('select count(*)::int as count from public.task_frequency_periods')
      expect(others.rows[0].count).toBe(0)
    } finally {
      await db.query('rollback')
    }

    await expect(
      asUser(db, ana, async (query) => {
        const id = await taskId(query, 'Baño')
        await query(
          `insert into public.task_frequency_periods (household_id, task_id, frequency, interval_days, starts_on, ends_on)
           values ($1, $2, 'interval', 3, current_date, current_date)`,
          [anaHousehold, id],
        )
      }),
    ).rejects.toMatchObject({ code: '42501' })
    await expect(
      asUser(db, null, (query) => query('select count(*) from public.task_frequency_periods')),
    ).rejects.toMatchObject({ code: '42501' })
  })
})

describe('revisión del código · la vuelta nueva no repite una vuelta ya guardada', () => {
  it('una de cada N días hecha antes de tiempo, al cambiar su frecuencia, no empieza en el día de la vuelta ya hecha', async () => {
    // Baño (cada 3 días) se marca hoy con la vuelta de mañana, antes de tiempo. Al pasarla a
    // cada 1 día, su vuelta nueva empezaría mañana (hoy + 1), el mismo día que la ya guardada,
    // y no se podría marcar nunca (task_rounds_task_id_starts_on_key).
    const saved = await asUser(db, ana, async (query) => {
      const id = await taskId(query, 'Baño')
      await query('insert into public.task_rounds (household_id, task_id, starts_on) values ($1, $2, $3)', [
        anaHousehold,
        id,
        await day(1),
      ])
      const { rows } = await change(query, id, 'interval', { days: 1 })
      return rows[0].saved
    })
    expect(saved.frequency_changed_on).toBe(await day(2))
  })

  /**
   * Un usuario nuevo con «Superficies» pasada a cada 7 días (como administrador) y su vuelta
   * `roundStartsOn` hecha antes de tiempo el día `completedDaysAgo` (hace esos días). Devuelve
   * el usuario, su hogar y la tarea; se borra al final de cada prueba.
   */
  async function earlyDoneSurfaces(roundStartsOn: string, completedDaysAgo: number) {
    const user = await createUser(db)
    const { rows } = await db.query(
      `update public.tasks t set frequency = 'interval', interval_days = 7, biweekly_start_on = null, weekly_start_on = null,
         created_on = (now() at time zone 'Europe/Madrid')::date - 30
       from public.household_members m
       where m.household_id = t.household_id and m.user_id = $1 and t.name = 'Superficies'
       returning t.id, t.household_id`,
      [user],
    )
    const { id, household_id } = rows[0]
    await db.query(
      `insert into public.task_rounds (household_id, task_id, starts_on, completed_on)
       values ($1, $2, $3, (now() at time zone 'Europe/Madrid')::date - $4::int)`,
      [household_id, id, roundStartsOn, completedDaysAgo],
    )
    return { user, household: household_id as string, task: id as string }
  }

  /** Apunta Cocina hecha hoy en la vuelta que empieza `startsOn` (sin plazo), como administrador. */
  async function kitchenDoneToday(household: string, task: string, startsOn: string) {
    await db.query(
      `insert into public.task_part_completions (household_id, task_id, part_id, starts_on)
       select $1, $2, p.id, $3 from public.task_parts p where p.task_id = $2 and p.name = 'Cocina'`,
      [household, task, startsOn],
    )
  }

  it('después del cambio, la vuelta siguiente se puede apuntar (antes chocaba con la ya guardada)', async () => {
    // Hecha ayer con la vuelta de mañana. Pasada a cada 2 días, la vuelta nueva empezaría
    // mañana (ayer + 2), el día de la ya guardada.
    const { user, household, task } = await earlyDoneSurfaces(await day(1), 1)
    try {
      await asUser(db, user, async (query) => {
        const { rows } = await change(query, task, 'interval', { days: 2 })
        const since: string = rows[0].saved.frequency_changed_on
        // La vuelta que muestra la app: la última vez + 2 días, o desde el cambio.
        const startsOn = await maxDay(since, await day(-1), 2)
        await query('insert into public.task_rounds (household_id, task_id, starts_on) values ($1, $2, $3)', [
          household,
          task,
          startsOn,
        ])
      })
    } finally {
      await deleteUsers(db, [user])
    }
  })

  it('con la vuelta a medias, sus partes pasan a una vuelta que no choca con la ya guardada', async () => {
    const { user, household, task } = await earlyDoneSurfaces(await day(1), 1)
    try {
      // La vuelta en curso empieza la última vez + 7 días: hace 1 día + 7 = dentro de 6.
      const current = await day(6)
      await kitchenDoneToday(household, task, current)
      const result = await asUser(db, user, async (query) => {
        const { rows } = await change(query, task, 'interval', { days: 2, roundStartsOn: current })
        return { saved: rows[0].saved, completions: await completionsOf(query, task) }
      })
      expect(result.saved.carried).toBe(true)
      expect(result.saved.round_starts_on).toBe(await day(2))
      expect(result.completions).toEqual([{ starts_on: await day(2), due_by: null }])
    } finally {
      await deleteUsers(db, [user])
    }
  })

  it('a fin de semana, las partes no pasan a este finde si ya hay una vuelta guardada de un finde posterior', async () => {
    // Una de cada N días hecha el viernes pasado con la vuelta del sábado de la semana que
    // viene, y con Cocina hecha hoy en la vuelta en curso. Si sus partes pasaran a la vuelta
    // de este finde, la semanal chocaría el finde siguiente con la vuelta ya guardada.
    const nextSaturday = await weekStart(7)
    const friday = await weekStart(-1)
    const { rows: ago } = await db.query(`select ((now() at time zone 'Europe/Madrid')::date - $1::date) as days`, [friday])
    const { user, household, task } = await earlyDoneSurfaces(nextSaturday, ago[0].days)
    try {
      const current = await weekStart(0)
      await kitchenDoneToday(household, task, current)
      const saved = await asUser(db, user, async (query) => {
        const { rows } = await change(query, task, 'weekend_weekly', { roundStartsOn: current })
        return rows[0].saved
      })
      expect(saved.carried).toBe(false)
      expect(saved.frequency_changed_on > nextSaturday).toBe(true)
    } finally {
      await deleteUsers(db, [user])
    }
  })
})
