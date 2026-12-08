import { addDays, localDateIn } from '../domain/dates'
import type { CompletedRound, DonePart, FrequencyPeriod, HistoryPart, PartHistory, PartPeriod } from '../domain/history'
import type { LocalDate } from '../domain/task'
import { throwOnLoadError } from './errors'
import { getSupabase } from './supabase-client'
import { toFrequency, type FrequencyColumns } from './tasks'

// US-31 · Lo guardado de las vueltas, para el histórico: las vueltas terminadas
// (`task_rounds`) y las partes hechas (`task_part_completions`). Las reglas RLS hacen que
// cada usuario solo vea las de su hogar.

/** Una fila de `task_rounds`. */
type RoundRow = {
  task_id: string
  starts_on: string | null
  due_by: string | null
  due_on: string | null
  completed_on: string
  skipped: boolean
}

/** Una fila de la vista `history_part_completions`. */
type DonePartRow = {
  task_id: string
  part_id: string
  starts_on: string | null
  due_by: string | null
  weight: number
  archived_on: string | null
  completed_on: string
}

/** Una fila de `task_parts`. */
type PartRow = {
  id: string
  task_id: string
  name: string
  default_key: string | null
  weight: number
  position: number
  created_at: string
  archived_on: string | null
}

/** Una fila de `task_part_periods`. */
type PartPeriodRow = { part_id: string; name: string; default_key: string | null; weight: number; ends_on: string }

/** Una fila de `task_frequency_periods`. */
type FrequencyPeriodRow = FrequencyColumns & { task_id: string; starts_on: string; ends_on: string }

function toCompletedRound(row: RoundRow): CompletedRound {
  return {
    taskId: row.task_id,
    startsOn: row.starts_on,
    dueBy: row.due_by,
    dueOn: row.due_on,
    completedOn: row.completed_on,
    skipped: row.skipped,
  }
}

function toDonePart(row: DonePartRow): DonePart {
  return {
    taskId: row.task_id,
    partId: row.part_id,
    startsOn: row.starts_on,
    dueBy: row.due_by,
    weight: row.weight,
    removedOn: row.archived_on,
    completedOn: row.completed_on,
  }
}

function toHistoryPart(row: PartRow): HistoryPart {
  return {
    id: row.id,
    taskId: row.task_id,
    name: row.name,
    defaultKey: row.default_key,
    weight: row.weight,
    position: row.position,
    // El día en Madrid, como «hoy» en toda la app.
    createdOn: localDateIn('Europe/Madrid', new Date(row.created_at)),
    removedOn: row.archived_on,
  }
}

function toPartPeriod(row: PartPeriodRow): PartPeriod {
  return { partId: row.part_id, name: row.name, defaultKey: row.default_key, weight: row.weight, endsOn: row.ends_on }
}

function toFrequencyPeriod(row: FrequencyPeriodRow): FrequencyPeriod {
  return { taskId: row.task_id, frequency: toFrequency(row), startsOn: row.starts_on, endsOn: row.ends_on }
}

/**
 * Lo que hace falta para el histórico de los días de `from` a `to`: las vueltas terminadas
 * esos días o la semana anterior (las de fin de semana cuyo plazo acaba esos días pueden
 * haberse terminado hasta 6 días antes) y las partes hechas de las vueltas de fin de semana
 * cuyo plazo acaba esos días, con el día en que se quitó la parte (US-51), si se quitó. US-58 ·
 * Y también las partes hechas de esas vueltas terminadas, para su detalle: la vista
 * `history_part_completions` da cada parte con el día en que se completó su vuelta, así que
 * todo llega a la vez.
 */
export async function listHistory(
  from: LocalDate,
  to: LocalDate,
): Promise<{ rounds: CompletedRound[]; parts: DonePart[] }> {
  const supabase = getSupabase()
  const roundsFrom = addDays(from, -6)
  const [rounds, parts] = await Promise.all([
    supabase
      .from('task_rounds')
      .select('task_id, starts_on, due_by, due_on, completed_on, skipped')
      .gte('completed_on', roundsFrom)
      .lte('completed_on', to),
    supabase
      .from('history_part_completions')
      .select('task_id, part_id, starts_on, due_by, weight, archived_on, completed_on')
      .or(
        `and(due_by.gte.${from},due_by.lte.${to}),and(round_completed_on.gte.${roundsFrom},round_completed_on.lte.${to})`,
      ),
  ])
  throwOnLoadError(rounds.error ?? parts.error, 'historyLoad')
  return {
    rounds: (rounds.data as RoundRow[]).map(toCompletedRound),
    parts: (parts.data as DonePartRow[]).map(toDonePart),
  }
}

/**
 * US-58 · Las partes de las tareas del hogar, también las quitadas, y el nombre y el peso que
 * tuvieron antes de cambiarlos (`task_part_periods`), para el detalle de cada vuelta. Son
 * pocas, así que se leen todas.
 */
export async function listPartHistory(): Promise<PartHistory> {
  const supabase = getSupabase()
  const [parts, periods] = await Promise.all([
    supabase.from('task_parts').select('id, task_id, name, default_key, weight, position, created_at, archived_on'),
    supabase.from('task_part_periods').select('part_id, name, default_key, weight, ends_on'),
  ])
  throwOnLoadError(parts.error ?? periods.error, 'historyLoad')
  return {
    parts: (parts.data as PartRow[]).map(toHistoryPart),
    periods: (periods.data as PartPeriodRow[]).map(toPartPeriod),
  }
}

/**
 * US-53 · Las frecuencias que tuvieron las tareas del hogar antes de la actual
 * (`task_frequency_periods`), para calcular las vueltas no completadas de cada una. Son pocas
 * (una por cada cambio), así que se leen todas.
 */
export async function listFrequencyPeriods(): Promise<FrequencyPeriod[]> {
  const { data, error } = await getSupabase()
    .from('task_frequency_periods')
    .select('task_id, frequency, interval_days, biweekly_start_on, weekly_start_on, starts_on, ends_on')
  throwOnLoadError(error, 'historyLoad')
  return (data as FrequencyPeriodRow[]).map(toFrequencyPeriod)
}
