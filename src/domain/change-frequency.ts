// US-53 · Cambiar cada cuánto toca una tarea. TypeScript puro.

import { addDays, dayOfWeek } from './dates'
import type { Round } from './frequency'
import type { Language } from './language'
import { nextWeekends, validateFrequency, type FrequencyDraft, type FrequencyErrors } from './new-task'
import { roundProgress } from './progress'
import type { Frequency, LocalDate, Task } from './task'

/**
 * El formulario, con la frecuencia que tiene la tarea: su tipo y, en las de cada N días, sus
 * días. El primer finde de una de cada 15 días y la fecha de una puntual empiezan sin elegir:
 * elegirlos es cambiarlos (la fecha de una puntual se cambia con «Cambiar fecha», US-38).
 */
export function frequencyDraftOf(task: Pick<Task, 'frequency'>): FrequencyDraft {
  const { frequency } = task
  return {
    frequencyKind: frequency.kind,
    intervalDays: frequency.kind === 'interval' ? String(frequency.days) : '',
    firstDueOn: null,
    biweeklyStartOn: null,
    dueOn: null,
  }
}

/** El sábado de esta semana, de sábado a viernes: el de la vuelta de fin de semana de ahora. */
function weekStart(today: LocalDate): LocalDate {
  return addDays(today, -((dayOfWeek(today) + 1) % 7))
}

/** Las partes hechas en la vuelta que se muestra (si la hay, está a medias). */
function doneInRound(task: Pick<Task, 'partCompletions'>, round: Round | null) {
  if (round === null) return []
  return task.partCompletions.filter((completion) => completion.startsOn === round.startsOn)
}

/**
 * Al cambiar a una de fin de semana con la vuelta a medias, el sábado de la vuelta a la que
 * pasan sus partes hechas: la de este finde (de sábado a viernes), si todas se hicieron desde
 * ese sábado, la tarea ya existía ese finde y este finde no se ha hecho ya. Si no, `null`: la
 * vuelta nueva empieza después, y las partes se quedan en la de antes. Lo mismo que hace la
 * base de datos (`change_task_frequency`).
 */
export function weekendCarryStart(
  task: Pick<Task, 'partCompletions' | 'createdOn' | 'lastCompletedOn'>,
  round: Round | null,
  today: LocalDate,
): LocalDate | null {
  const done = doneInRound(task, round)
  const saturday = weekStart(today)
  const friday = addDays(saturday, 6)
  const doneThisWeek = task.lastCompletedOn !== null && task.lastCompletedOn >= saturday && task.lastCompletedOn <= friday
  if (
    done.length === 0 ||
    done.some((completion) => completion.completedOn < saturday) ||
    task.createdOn > addDays(saturday, 1) ||
    doneThisWeek
  ) {
    return null
  }
  return saturday
}

/**
 * Los dos findes que se ofrecen para empezar una de cada 15 días: los dos próximos, como al
 * crearla (US-33). Si la vuelta en curso está a medias y sus partes pueden pasar a la de este
 * finde, este finde (aunque hoy sea entre semana) y el siguiente. Si está a medias y no
 * pueden, desde el finde siguiente al suyo: la vuelta nueva no puede ser la misma.
 */
export function changeFrequencyWeekends(
  task: Pick<Task, 'parts' | 'partCompletions' | 'createdOn' | 'lastCompletedOn'>,
  round: Round | null,
  today: LocalDate,
): [LocalDate, LocalDate] {
  const carryStart = weekendCarryStart(task, round, today)
  if (carryStart !== null) return [carryStart, addDays(carryStart, 7)]
  const options = nextWeekends(today)
  const halfDone =
    round !== null && round.startsOn !== null && roundProgress(task, round).parts.some((part) => part.done)
  if (halfDone && options.includes(round.startsOn as LocalDate)) {
    return nextWeekends(addDays(round.startsOn as LocalDate, 2))
  }
  return options
}

/**
 * Comprueba el formulario: la frecuencia elegida, con lo que pide cada una (como al crear la
 * tarea, pero sin el día de la primera vez en las de cada N días: lo pone la base de datos).
 * `unchanged` si es la que ya tiene (el mismo tipo y los mismos días, o sin elegir otro
 * primer finde): no hay nada que guardar.
 */
export function validateFrequencyChange(
  task: Pick<Task, 'frequency'>,
  draft: FrequencyDraft,
  language: Language,
  today: LocalDate,
):
  | { status: 'valid'; frequency: Frequency }
  | { status: 'unchanged' }
  | { status: 'invalid'; errors: FrequencyErrors } {
  if (isUnchanged(task.frequency, draft)) return { status: 'unchanged' }
  const { frequency, errors } = validateFrequency(draft, language, today, { firstDueOn: false })
  if (frequency === null) return { status: 'invalid', errors }
  return { status: 'valid', frequency }
}

function isUnchanged(current: Frequency, draft: FrequencyDraft): boolean {
  if (draft.frequencyKind !== current.kind) return false
  switch (current.kind) {
    case 'weekendWeekly':
    case 'oneOff':
      return true
    case 'weekendBiweekly':
      return draft.biweeklyStartOn === null || draft.biweeklyStartOn === current.startOn
    case 'interval':
      return draft.intervalDays.trim() === String(current.days)
  }
}

/** Las partes hechas de la vuelta a medias han pasado de la vuelta que empezaba `from` a la que empieza `to`. */
export type FrequencyCarry = { from: LocalDate | null; to: LocalDate | null }

/**
 * La tarea con la frecuencia nueva, como la ha guardado la base de datos: desde el día
 * `frequencySince` y, en las de cada N días, con el día en que toca si ya había pasado
 * (`nextDueOn`). Si las partes hechas de la vuelta a medias han pasado a la vuelta nueva
 * (`carried`), pasan de la vuelta que empezaba `from` a la que empieza `to` (`null` en una
 * puntual). Al pasar a puntual, sin «última vez»: en una puntual es el día en que se hizo como
 * puntual, y aún no se ha hecho (como lo lee `storage/`).
 */
export function withFrequencyChanged<
  T extends Pick<Task, 'frequency' | 'frequencySince' | 'lastCompletedOn' | 'partCompletions'>,
>(
  task: T,
  frequency: Frequency,
  frequencySince: LocalDate,
  nextDueOn: LocalDate | null,
  carried: FrequencyCarry | null,
): T {
  return {
    ...task,
    frequency: frequency.kind === 'interval' ? { ...frequency, nextDueOn } : frequency,
    frequencySince,
    lastCompletedOn: frequency.kind === 'oneOff' ? null : task.lastCompletedOn,
    partCompletions:
      carried === null
        ? task.partCompletions
        : task.partCompletions.map((completion) =>
            completion.startsOn === carried.from ? { ...completion, startsOn: carried.to } : completion,
          ),
  }
}
