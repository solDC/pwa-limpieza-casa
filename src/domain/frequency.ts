// US-28 · Frecuencias: cuándo toca cada tarea. TypeScript puro.
// Las reglas están en «Conceptos» de docs/user-stories.md.

import { addDays, capitalize, daysBetween, dayOfWeek, formatDayMonth, formatShortDate } from './dates'
import type { Language } from './language'
import type { Frequency, LocalDate, Task } from './task'

/**
 * Una vuelta: desde cuándo toca (`null`: sin fecha, como una puntual) y hasta qué día
 * hay plazo (`null`: sin plazo).
 */
export type Round = {
  startsOn: LocalDate | null
  dueBy: LocalDate | null
}

/** US-58 · Para cuándo era una vuelta: su finde (el sábado), su fecha o sin fecha. */
export type RoundDue =
  | { kind: 'weekend'; saturday: LocalDate }
  | { kind: 'date'; day: LocalDate }
  | { kind: 'none' }

/** Para cuándo era una vuelta: el finde de `saturday`, si es de fin de semana; si no, `day`, si lo tiene. */
export function roundDue(saturday: LocalDate | null, day: LocalDate | null): RoundDue {
  if (saturday !== null) return { kind: 'weekend', saturday }
  return day !== null ? { kind: 'date', day } : { kind: 'none' }
}

/** Las tareas de fin de semana tocan el sábado y se pueden hacer hasta el viernes siguiente. */
const WEEKEND_ROUND_DAYS = 7

/** Cada cuántos días empieza una vuelta de una de fin de semana: cada 7 o cada 14. */
function weekendEvery(frequency: Frequency): 7 | 14 {
  return frequency.kind === 'weekendBiweekly' ? 14 : 7
}

/** Si es de fin de semana (semanal o cada 15 días). */
export function isWeekend(frequency: Frequency): boolean {
  return frequency.kind === 'weekendWeekly' || frequency.kind === 'weekendBiweekly'
}

/**
 * La vuelta actual de una tarea o, si ya se hizo, la siguiente, según el día en que se
 * terminó la última vuelta (`lastCompletedOn`, `null` si nunca).
 * Devuelve `null` si ya no vuelve a tocar (una puntual ya hecha).
 */
export function currentRound(
  task: Pick<Task, 'frequency' | 'frequencySince' | 'lastCompletedOn'>,
  today: LocalDate,
): Round | null {
  const { frequency, lastCompletedOn } = task
  switch (frequency.kind) {
    case 'weekendWeekly': {
      const saturday = saturdayOnOrBefore(today)
      return notBefore(weekendRound(saturday, weekendEvery(frequency), lastCompletedOn), firstWeekend(task))
    }
    case 'weekendBiweekly': {
      if (today < frequency.startOn) {
        return notBefore(weekendRound(frequency.startOn, weekendEvery(frequency), lastCompletedOn), firstWeekend(task))
      }
      const weeksSinceStart = Math.floor(daysBetween(frequency.startOn, today) / 7)
      const every = weekendEvery(frequency)
      const saturday = addDays(frequency.startOn, Math.floor(weeksSinceStart / 2) * every)
      // En la semana que no toca, ya se ve el finde siguiente.
      const current = weeksSinceStart % 2 === 0 ? saturday : addDays(saturday, every)
      return notBefore(weekendRound(current, every, lastCompletedOn), firstWeekend(task))
    }
    case 'interval': {
      // Aunque se haya elegido otro día para la próxima vez (US-41): ese día lo dice
      // `dueDate()`, y la vuelta es la misma, con sus partes hechas.
      // US-53 · Nunca antes del día desde el que cuenta la frecuencia (el del cambio): así
      // empieza sin retraso. Sin cambios, ese día es el de creación, anterior a la última vez.
      const next = lastCompletedOn ? addDays(lastCompletedOn, frequency.days) : task.frequencySince
      return { startsOn: next > task.frequencySince ? next : task.frequencySince, dueBy: null }
    }
    case 'oneOff':
      // Su vuelta va siempre sin fecha, aunque la tarea tenga una (US-38): así, al cambiar
      // la fecha, la vuelta es la misma y no se pierden sus partes hechas. Cuándo toca lo
      // dice `dueDate()`.
      // US-53 · En una puntual, `lastCompletedOn` es el día en que se hizo como puntual: una
      // que antes tenía otra frecuencia no está hecha por haberse hecho con aquella (lo
      // tienen en cuenta `storage/` y `withFrequencyChanged()`).
      return lastCompletedOn ? null : { startsOn: null, dueBy: null }
  }
}

/** El sábado de la semana de ese día, de sábado a viernes: el de su vuelta de fin de semana. */
export function saturdayOnOrBefore(day: LocalDate): LocalDate {
  return addDays(day, -((dayOfWeek(day) + 1) % 7))
}

/** Si la última vez que se hizo cae en la vuelta de fin de semana que empieza ese sábado. */
export function doneInWeekend(lastCompletedOn: LocalDate | null, saturday: LocalDate): boolean {
  return (
    lastCompletedOn !== null &&
    lastCompletedOn >= saturday &&
    lastCompletedOn <= addDays(saturday, WEEKEND_ROUND_DAYS - 1)
  )
}

/**
 * El sábado del finde de hoy, si es sábado o domingo; si no, el del siguiente. Es el primer
 * finde que se puede elegir al crear una tarea de cada 15 días (US-33) o al mover una de fin
 * de semana (US-42).
 */
export function thisOrNextWeekend(today: LocalDate): LocalDate {
  const saturday = saturdayOnOrBefore(today)
  return addDays(today, -1) <= saturday ? saturday : addDays(saturday, 7)
}

/**
 * US-48 · El sábado de la primera vuelta de una tarea de fin de semana: el primer finde de
 * su calendario cuyo sábado o domingo es el día en que se creó o después. Así, una tarea
 * creada entre semana no empieza con retraso por un finde que ya había pasado. Lo mismo al
 * cambiarle la frecuencia (US-53): cuenta desde el día del cambio (`frequencySince`).
 * US-42 · En una semanal movida a otro finde, ese finde, si es posterior (en las de cada 15
 * días, moverla cambia el primer finde de su calendario, `startOn`).
 */
function firstWeekend(task: Pick<Task, 'frequency' | 'frequencySince'>): LocalDate {
  // El último sábado que aún vale: el de la víspera, si se crea (o se cambia) en domingo.
  const earliest = addDays(task.frequencySince, -1)
  if (task.frequency.kind === 'weekendBiweekly') {
    const { startOn } = task.frequency
    if (earliest <= startOn) return startOn
    return addDays(startOn, Math.ceil(daysBetween(startOn, earliest) / 14) * 14)
  }
  const saturday = saturdayOnOrBefore(task.frequencySince)
  const first = saturday >= earliest ? saturday : addDays(saturday, 7)
  const startOn = task.frequency.kind === 'weekendWeekly' ? task.frequency.startOn : null
  return startOn !== null && startOn > first ? startOn : first
}

/**
 * US-31 · Las vueltas de una tarea de fin de semana cuyo plazo (el viernes) está entre `from`
 * y `to` y ya ha pasado (antes de `today`), según el calendario que tiene ahora la tarea:
 * desde su primer finde (US-48, o el finde al que se movió, US-42), cada 7 o 14 días. En las
 * demás tareas, ninguna: no tienen plazo.
 * US-53 · Con `before`, solo las que acabaron antes de ese día: las de una frecuencia que dejó
 * de valer ese día.
 */
export function pastWeekendRounds(
  task: Pick<Task, 'frequency' | 'frequencySince'>,
  from: LocalDate,
  to: LocalDate,
  today: LocalDate,
  before?: LocalDate,
): Round[] {
  const { frequency } = task
  if (!isWeekend(frequency)) return []
  const every = weekendEvery(frequency)
  const first = firstWeekend(task)
  const lastDueBy = to < today ? to : addDays(today, -1)
  // El primer sábado cuyo viernes no es anterior a `from`.
  const skip = Math.max(0, Math.ceil(daysBetween(first, addDays(from, -(WEEKEND_ROUND_DAYS - 1))) / every))
  const rounds: Round[] = []
  for (let saturday = addDays(first, skip * every); ; saturday = addDays(saturday, every)) {
    const dueBy = addDays(saturday, WEEKEND_ROUND_DAYS - 1)
    // US-53 · De una frecuencia que dejó de valer, solo las que ya habían pasado de plazo: la
    // vuelta que aún tenía plazo al cambiarla no sale como no completada (se cambió a
    // propósito, como la que se mueve a otro finde, US-42).
    if (dueBy > lastDueBy || (before !== undefined && dueBy >= before)) break
    rounds.push({ startsOn: saturday, dueBy })
  }
  return rounds
}

/** La vuelta, o la que empieza el sábado `first` si es anterior a ese día. */
function notBefore(round: Round, first: LocalDate): Round {
  if (round.startsOn !== null && round.startsOn >= first) return round
  return { startsOn: first, dueBy: addDays(first, WEEKEND_ROUND_DAYS - 1) }
}

/** La vuelta que empieza ese sábado o, si ya se hizo dentro de ella, la siguiente. */
function weekendRound(saturday: LocalDate, every: number, lastCompletedOn: LocalDate | null): Round {
  const startsOn = doneInWeekend(lastCompletedOn, saturday) ? addDays(saturday, every) : saturday
  return { startsOn, dueBy: addDays(startsOn, WEEKEND_ROUND_DAYS - 1) }
}

/** Cuántos findes se ofrecen al mover una tarea de fin de semana (US-42). */
const MOVE_WEEKEND_OPTIONS = 8

/**
 * US-42 · Los findes (sus sábados) a los que se puede mover una tarea de fin de semana: los
 * próximos, desde el actual (el de hoy, si es sábado o domingo; si no, el siguiente), sin
 * el de la vuelta que se muestra ni los que ya están hechos.
 */
export function moveWeekendOptions(
  task: Pick<Task, 'lastCompletedOn'>,
  round: Round,
  today: LocalDate,
): LocalDate[] {
  const first = thisOrNextWeekend(today)
  const { lastCompletedOn } = task
  const options: LocalDate[] = []
  for (let saturday = first; options.length < MOVE_WEEKEND_OPTIONS; saturday = addDays(saturday, 7)) {
    if (saturday !== round.startsOn && !doneInWeekend(lastCompletedOn, saturday)) options.push(saturday)
  }
  return options
}

/** US-42 · El nombre de un finde por su sábado: «finde del 28 nov», «weekend of 28 Nov». */
export function describeWeekend(saturday: LocalDate, language: Language): string {
  return DUE_TEXTS[language].weekendOf(formatDayMonth(saturday, language))
}

/**
 * El día en que toca una vuelta (`null`: sin fecha). El de su inicio o: en las puntuales, su
 * fecha, si tiene (US-38); en las de cada N días, el día elegido para la próxima vez, si se
 * ha cambiado (US-41). La vuelta sigue empezando el día que le tocaba, para que al cambiar el
 * día no se pierdan sus partes hechas.
 */
export function dueDate(frequency: Frequency, round: Round): LocalDate | null {
  if (frequency.kind === 'oneOff') return frequency.dueOn
  if (frequency.kind === 'interval' && frequency.nextDueOn !== null) return frequency.nextDueOn
  return round.startsOn
}

/**
 * Si se puede marcar como hecha la vuelta que se muestra (US-30).
 * Las de fin de semana, solo durante su vuelta (del sábado al viernes): si ya se hizo,
 * se muestra el finde siguiente, que aún no ha empezado. Las de «cada N días» y las
 * puntuales, también antes de que toquen (la siguiente se cuenta desde el día en que se
 * hacen), pero no dos veces el mismo día.
 */
export function canMarkDone(
  task: Pick<Task, 'frequency' | 'lastCompletedOn' | 'lastRoundOn'>,
  round: Round,
  today: LocalDate,
): boolean {
  if (isWeekend(task.frequency)) return round.startsOn !== null && round.startsOn <= today
  // Una tarea no se hace dos veces el mismo día, tampoco si se pasó a puntual (`lastRoundOn`).
  return task.lastCompletedOn !== today && task.lastRoundOn !== today
}

/**
 * Cómo está una vuelta hoy (US-29): retrasada (con cuántos días), toca hoy, pendiente sin
 * fecha (las puntuales sin fecha, que nunca van con retraso) o toca más adelante.
 */
export type Due =
  | { status: 'overdue'; days: number }
  | { status: 'today' }
  | { status: 'pending' }
  | { status: 'upcoming' }

/**
 * Las de fin de semana tocan el sábado y el domingo; de lunes a viernes van con retraso,
 * contando desde el lunes (el lunes, 1 día). Las de cada N días y las puntuales con fecha,
 * desde el día siguiente al que tocaban.
 */
export function dueStatus(frequency: Frequency, round: Round, today: LocalDate): Due {
  const date = dueDate(frequency, round)
  if (date === null) return { status: 'pending' }
  if (date > today) return { status: 'upcoming' }
  // El último día que toca sin retraso: el domingo en las de fin de semana.
  const lastDay = isWeekend(frequency) ? addDays(date, 1) : date
  const days = daysBetween(lastDay, today)
  return days > 0 ? { status: 'overdue', days } : { status: 'today' }
}

/**
 * US-64 · La etiqueta de cuándo toca, en cada tarjeta de «Qué toca». `tone` es el color: amarillo
 * (con retraso), verde (toca hoy) y gris (más adelante o sin fecha). `note` va al lado de la
 * etiqueta, fuera de ella: cuándo tocaba, solo si va con retraso.
 */
export type DueBadge = {
  tone: 'overdue' | 'today' | 'upcoming' | 'none'
  label: string
  note: string | null
}

/**
 * «42 días de retraso» (con «Tocaba el dom 25 oct» o «Tocaba el finde del 14 nov» al lado),
 * «Toca hoy», «Toca este finde», «Mié 9 dic · En 3 días», «Lun 7 dic · Mañana»,
 * «Finde del 12 dic · En 6 días» (lo que falta hasta el sábado) o «Sin fecha».
 */
export function dueBadge(
  frequency: Frequency,
  round: Round,
  today: LocalDate,
  language: Language,
): DueBadge {
  const text = BADGE_TEXTS[language]
  const date = dueDate(frequency, round)
  if (date === null) return { tone: 'none', label: text.noDate, note: null }
  const due = dueStatus(frequency, round, today)
  const weekend = isWeekend(frequency)
  if (due.status === 'overdue') {
    const when = weekend
      ? DUE_TEXTS[language].theWeekendOf(formatDayMonth(date, language))
      : formatShortDate(date, language)
    return { tone: 'overdue', label: text.overdue(due.days), note: text.wasDue(when) }
  }
  if (due.status === 'today') {
    return { tone: 'today', label: weekend ? text.thisWeekend : text.today, note: null }
  }
  const day = weekend
    ? capitalize(DUE_TEXTS[language].weekendOf(formatDayMonth(date, language)))
    : capitalize(formatShortDate(date, language))
  const days = daysBetween(today, date)
  return { tone: 'upcoming', label: `${day} · ${days === 1 ? text.tomorrow : text.inDays(days)}`, note: null }
}

const BADGE_TEXTS = {
  es: {
    noDate: 'Sin fecha',
    today: 'Toca hoy',
    thisWeekend: 'Toca este finde',
    tomorrow: 'Mañana',
    inDays: (days: number) => `En ${days} días`,
    overdue: (days: number) => (days === 1 ? '1 día de retraso' : `${days} días de retraso`),
    wasDue: (when: string) => `Tocaba el ${when}`,
  },
  en: {
    noDate: 'No date',
    today: 'Due today',
    thisWeekend: 'Due this weekend',
    tomorrow: 'Tomorrow',
    inDays: (days: number) => `In ${days} days`,
    overdue: (days: number) => (days === 1 ? '1 day overdue' : `${days} days overdue`),
    wasDue: (when: string) => `Was due ${when}`,
  },
} satisfies Record<Language, unknown>

// Partes de las fechas de fin de semana: «finde del 14 nov» o «weekend of 14 Nov» (también en
// describeWeekend) y «the weekend of 14 Nov» (en «Was due the weekend of 14 Nov»).
const DUE_TEXTS = {
  es: {
    weekendOf: (date: string) => `finde del ${date}`,
    theWeekendOf: (date: string) => `finde del ${date}`,
  },
  en: {
    weekendOf: (date: string) => `weekend of ${date}`,
    theWeekendOf: (date: string) => `the weekend of ${date}`,
  },
} satisfies Record<Language, unknown>
