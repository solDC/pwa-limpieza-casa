import { addDays, formatShortDate } from './dates'
import { canMarkDone, isWeekend, type Round } from './frequency'
import type { Language } from './language'
import type { LocalDate, Task } from './task'

// US-46 · Marcar como hecha en un día anterior: qué días se pueden elegir para la vuelta que
// se muestra, y el aviso del formulario. Las mismas reglas que comprueba la base de datos
// (complete_task_on), para que el día elegido no pise otras vueltas.
// US-59 · Marcar una parte en un día anterior: en una tarea con partes, «Marcar en otro día»
// marca las partes elegidas ese día, con las mismas reglas salvo una (complete_parts_on): el
// día puede ser anterior al de otra parte ya hecha.

type DoneOnTask = Pick<
  Task,
  'frequency' | 'frequencySince' | 'lastCompletedOn' | 'lastRoundOn' | 'parts' | 'partCompletions'
>

/**
 * El primer día en que se puede decir que se hizo la vuelta:
 * - nunca antes del día desde el que cuenta la frecuencia (el día en que se creó la tarea o
 *   en que se cambió su frecuencia, US-53);
 * - las de fin de semana, desde el sábado de su vuelta;
 * - todas, desde el día siguiente a la última vez que se hizo (las vueltas se apuntan en
 *   orden), también con la frecuencia que tenía antes si se pasó a puntual (`lastRoundOn`);
 * - con partes ya hechas en la vuelta, desde el último día en que se hizo una: la vuelta no
 *   acaba antes que sus partes.
 */
export function earliestDoneOn(task: DoneOnTask, round: Round): LocalDate {
  const days = [earliestPartDoneOn(task, round)]
  for (const completion of task.partCompletions) {
    if (completion.startsOn === round.startsOn) days.push(completion.completedOn)
  }
  return latest(days)
}

/**
 * US-59 · El primer día en que se puede decir que se hicieron unas partes de la vuelta: los
 * mismos límites que `earliestDoneOn()`, menos el de las partes ya hechas, porque las partes
 * de una vuelta se hacen en cualquier orden. Si con ellas se terminan todas, la vuelta queda
 * terminada el día de la última parte hecha (`withPartsDone()`).
 */
export function earliestPartDoneOn(task: DoneOnTask, round: Round): LocalDate {
  const days = [task.frequencySince]
  if (isWeekend(task.frequency) && round.startsOn !== null) days.push(round.startsOn)
  for (const last of [task.lastCompletedOn, task.lastRoundOn]) {
    if (last) days.push(addDays(last, 1))
  }
  return latest(days)
}

function latest(days: LocalDate[]): LocalDate {
  return days.reduce((last, day) => (day > last ? day : last))
}

/**
 * Si se puede marcar la vuelta en un día anterior a hoy («Marcar en otro día» en el menú): si
 * se puede marcar hoy y hay algún día anterior que valga. En una tarea con partes, para alguna
 * de las que faltan (US-59).
 */
export function canMarkEarlier(task: DoneOnTask, round: Round, today: LocalDate): boolean {
  const earliest = task.parts.length > 0 ? earliestPartDoneOn(task, round) : earliestDoneOn(task, round)
  return canMarkDone(task, round, today) && earliest < today
}

/** El día que sale elegido al abrir el formulario: ayer (solo se abre si ayer vale). */
export function defaultDoneOn(today: LocalDate): LocalDate {
  return addDays(today, -1)
}

/**
 * El aviso del día elegido, o `undefined` si vale: entre `earliest` (`earliestDoneOn()` o, con
 * partes, `earliestPartDoneOn()`) y hoy, los dos incluidos. '' es sin día.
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

/** US-59 · El aviso de las partes elegidas, o `undefined` si vale: al menos una. */
export function donePartsError(partIds: string[], language: Language): string | undefined {
  return partIds.length > 0 ? undefined : TEXTS[language].noParts
}

const TEXTS = {
  es: { between: (earliest: string) => `Elige un día del ${earliest} a hoy.`, noParts: 'Elige al menos una parte.' },
  en: { between: (earliest: string) => `Choose a day from ${earliest} to today.`, noParts: 'Choose at least one part.' },
} satisfies Record<Language, unknown>
