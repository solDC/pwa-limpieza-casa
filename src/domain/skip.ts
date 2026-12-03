// US-49 · Saltarse una vuelta: cuándo se puede saltar y cuándo vuelve a tocar. TypeScript puro.
// Una vuelta saltada cuenta como hecha para lo que viene después (la siguiente, desde hoy),
// pero en el histórico sale como «Saltada».

import type { RoundDue } from './history'
import { currentRound, dueDate, isWeekend, type Round } from './frequency'
import { withRoundDone } from './progress'
import type { LocalDate, Task } from './task'

/**
 * Si se puede saltar la vuelta que muestra la lista (`round`): solo una que ya toca o va con
 * retraso (la de fin de semana, desde su sábado; la de cada N días, desde el día en que toca,
 * el elegido si lo hay, US-41), y nunca una puntual (se cancela, US-32). Tampoco si la tarea ya
 * tiene una vuelta hoy, con cualquier frecuencia (no se apuntan dos el mismo día). Como en la
 * base de datos (`skip_round`).
 */
export function canSkip(
  task: Pick<Task, 'frequency' | 'lastCompletedOn' | 'lastRoundOn'>,
  round: Round,
  today: LocalDate,
): boolean {
  if (task.frequency.kind === 'oneOff' || round.startsOn === null) return false
  if ((task.lastRoundOn ?? task.lastCompletedOn) === today) return false
  const dueOn = dueDate(task.frequency, round)
  return dueOn !== null && dueOn <= today
}

/** Cuándo vuelve a tocar si se salta hoy: como si se hubiera hecho hoy. */
export function nextDueAfterSkip(task: Task, today: LocalDate): RoundDue {
  const skipped = withRoundDone(task, today)
  const next = currentRound(skipped, today)
  if (next === null) return { kind: 'none' }
  if (isWeekend(skipped.frequency) && next.startsOn !== null) return { kind: 'weekend', saturday: next.startsOn }
  const dueOn = dueDate(skipped.frequency, next)
  return dueOn === null ? { kind: 'none' } : { kind: 'date', day: dueOn }
}
