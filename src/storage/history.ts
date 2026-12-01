import { addDays, localDateIn } from '../domain/dates'
import { AppError } from '../domain/errors'
import type { CompletedRound, DonePart, FrequencyPeriod, PartHistory } from '../domain/history'
import type { LocalDate } from '../domain/task'
import { getSupabase } from './supabase-client'
import { toFrequency, type FrequencyColumns } from './tasks'

// US-31 · Lo guardado de las vueltas, para el histórico: las vueltas terminadas
// (`task_rounds`) y las partes hechas (`task_part_completions`). Las reglas RLS hacen que
// cada usuario solo vea las de su hogar.

/**
 * Lo que hace falta para el histórico de los días de `from` a `to`: las vueltas terminadas
 * esos días o la semana anterior (las de fin de semana cuyo plazo acaba esos días pueden
 * haberse terminado hasta 6 días antes) y las partes hechas de las vueltas de fin de semana
 * cuyo plazo acaba esos días, con el día en que se quitó la parte (US-51), si se quitó. US-58 ·
 * Y también las partes hechas de esas vueltas terminadas, para su detalle.
 */
export async function listHistory(
  from: LocalDate,
  to: LocalDate,
): Promise<{ rounds: CompletedRound[]; parts: DonePart[] }> {
  const supabase = getSupabase()
  const [rounds, parts] = await Promise.all([
    supabase
      .from('task_rounds')
      .select('task_id, starts_on, due_by, due_on, completed_on')
      .gte('completed_on', addDays(from, -6))
      .lte('completed_on', to),
    supabase.from('task_part_completions').select(PART_COLUMNS).gte('due_by', from).lte('due_by', to),
  ])
  if (rounds.error || parts.error) throw new AppError('historyLoad')
  const completed = (rounds.data as RoundRow[]).map(
    (row): CompletedRound => ({
      taskId: row.task_id,
      startsOn: row.starts_on,
      dueBy: row.due_by,
      dueOn: row.due_on,
      completedOn: row.completed_on,
    }),
  )
  const done = [...(parts.data as unknown as PartRow[]).map(toDonePart), ...(await listRoundParts(completed))]
  // Una parte puede llegar dos veces (de una vuelta de fin de semana terminada): una sola.
  const unique = new Map(done.map((part) => [`${part.partId}|${part.startsOn}`, part]))
  return { rounds: completed, parts: [...unique.values()] }
}

const PART_COLUMNS =
  'task_id, part_id, starts_on, due_by, weight, task_parts!task_part_completions_part_fkey (archived_on)'

type RoundRow = {
  task_id: string
  starts_on: string | null
  due_by: string | null
  due_on: string | null
  completed_on: string
}

type PartRow = {
  task_id: string
  part_id: string
  starts_on: string | null
  due_by: string | null
  weight: number
  task_parts: { archived_on: string | null }
}

function toDonePart(row: PartRow): DonePart {
  return {
    taskId: row.task_id,
    partId: row.part_id,
    startsOn: row.starts_on,
    dueBy: row.due_by,
    weight: row.weight,
    removedOn: row.task_parts.archived_on,
  }
}

/**
 * US-58 · Las partes hechas de esas vueltas terminadas: las de sus tareas con esos días de
 * inicio (o sin fecha, las puntuales), y de ellas, las de cada vuelta.
 */
async function listRoundParts(rounds: CompletedRound[]): Promise<DonePart[]> {
  if (rounds.length === 0) return []
  const taskIds = [...new Set(rounds.map((round) => round.taskId))]
  const days = [...new Set(rounds.flatMap((round) => (round.startsOn ? [round.startsOn] : [])))]
  const startsOn = [
    ...(days.length ? [`starts_on.in.(${days.join(',')})`] : []),
    ...(rounds.some((round) => round.startsOn === null) ? ['starts_on.is.null'] : []),
  ]
  const { data, error } = await getSupabase()
    .from('task_part_completions')
    .select(PART_COLUMNS)
    .in('task_id', taskIds)
    .or(startsOn.join(','))
  if (error) throw new AppError('historyLoad')
  const keys = new Set(rounds.map((round) => `${round.taskId}|${round.startsOn}`))
  return (data as unknown as PartRow[])
    .map(toDonePart)
    .filter((part) => keys.has(`${part.taskId}|${part.startsOn}`))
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
  if (parts.error || periods.error) throw new AppError('historyLoad')
  return {
    parts: (
      parts.data as {
        id: string
        task_id: string
        name: string
        default_key: string | null
        weight: number
        position: number
        created_at: string
        archived_on: string | null
      }[]
    ).map((row) => ({
      id: row.id,
      taskId: row.task_id,
      name: row.name,
      defaultKey: row.default_key,
      weight: row.weight,
      position: row.position,
      // El día en Madrid, como «hoy» en toda la app.
      createdOn: localDateIn('Europe/Madrid', new Date(row.created_at)),
      removedOn: row.archived_on,
    })),
    periods: (
      periods.data as { part_id: string; name: string; default_key: string | null; weight: number; ends_on: string }[]
    ).map((row) => ({
      partId: row.part_id,
      name: row.name,
      defaultKey: row.default_key,
      weight: row.weight,
      endsOn: row.ends_on,
    })),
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
  if (error) throw new AppError('historyLoad')
  return (
    data as (FrequencyColumns & {
      task_id: string
      starts_on: string
      ends_on: string
    })[]
  ).map((row) => ({
    taskId: row.task_id,
    frequency: toFrequency(row),
    startsOn: row.starts_on,
    endsOn: row.ends_on,
  }))
}
