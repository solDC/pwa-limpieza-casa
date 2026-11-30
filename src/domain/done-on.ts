import { addDays, formatShortDate } from './dates'
import { canMarkDone, isWeekend, type Round } from './frequency'
import type { Language } from './language'
import type { LocalDate, Task } from './task'

// US-46 · Marcar como hecha en un día anterior: qué días se pueden elegir para la vuelta que
// se muestra, y el aviso del formulario. Las mismas reglas que comprueba la base de datos
// (complete_task_on), para que el día elegido no pise otras vueltas.

type DoneOnTask = Pick<Task, 'frequency' | 'frequencySince' | 'lastCompletedOn' | 'partCompletions'>

/**
 * El primer día en que se puede decir que se hizo la vuelta:
 * - nunca antes del día desde el que cuenta la frecuencia (el día en que se creó la tarea o
 *   en que se cambió su frecuencia, US-53);
 * - las de fin de semana, desde el sábado de su vuelta;
 * - todas, desde el día siguiente a la última vez que se hizo (las vueltas se apuntan en
 *   orden). En una puntual, `lastCompletedOn` es solo la última vez como puntual: si se hizo
 *   con otra frecuencia y se pasó a puntual ese mismo día, la base de datos rechaza ese día;
 * - con partes ya hechas en la vuelta, desde el último día en que se hizo una: la vuelta no
 *   acaba antes que sus partes.
 */
export function earliestDoneOn(task: DoneOnTask, round: Round): LocalDate {
  const days = [task.frequencySince]
  if (isWeekend(task.frequency) && round.startsOn !== null) days.push(round.startsOn)
  if (task.lastCompletedOn !== null) days.push(addDays(task.lastCompletedOn, 1))
  for (const completion of task.partCompletions) {
    if (completion.startsOn === round.startsOn) days.push(completion.completedOn)
  }
  return days.reduce((latest, day) => (day > latest ? day : latest))
}

/**
 * Si se puede marcar la vuelta en un día anterior a hoy («Marcar en otro día» en el menú): si
 * se puede marcar hoy y hay algún día anterior que valga.
 */
export function canMarkEarlier(task: DoneOnTask, round: Round, today: LocalDate): boolean {
  return canMarkDone(task, round, today) && earliestDoneOn(task, round) < today
}

/** El día que sale elegido al abrir el formulario: ayer (solo se abre si ayer vale). */
export function defaultDoneOn(today: LocalDate): LocalDate {
  return addDays(today, -1)
}

/**
 * El aviso del día elegido, o `undefined` si vale: entre `earliestDoneOn()` y hoy, los dos
 * incluidos. '' es sin día.
 */
export function doneOnError(
  doneOn: string,
  earliest: LocalDate,
  today: LocalDate,
  language: Language,
): string | undefined {
  const valid = /^\d{4}-\d{2}-\d{2}$/.test(doneOn) && doneOn >= earliest && doneOn <= today
  return valid ? undefined : TEXTS[language].between(formatShortDate(earliest, language))
}

const TEXTS = {
  es: { between: (earliest: string) => `Elige un día del ${earliest} a hoy.` },
  en: { between: (earliest: string) => `Choose a day from ${earliest} to today.` },
} satisfies Record<Language, unknown>
