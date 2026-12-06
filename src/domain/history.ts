// US-31 · El histórico: cómo acabó cada vuelta de las tareas. TypeScript puro.
// Las vueltas completadas y las partes hechas se guardan; las no completadas se calculan con
// el calendario que tiene ahora cada tarea (`pastWeekendRounds()`), sin guardar nada.

import { addDays, formatDayMonth, formatLongDate, formatShortDate } from './dates'
import { currentRound, dueDate, isWeekend, pastWeekendRounds, type Round } from './frequency'
import type { Language } from './language'
import { blocksItsName, sameTaskName } from './new-task'
import type { Frequency, LocalDate, Task } from './task'

/** Una vuelta terminada (una fila de `task_rounds`). */
export type CompletedRound = {
  taskId: string
  /** Desde cuándo tocaba (`null` en las puntuales). */
  startsOn: LocalDate | null
  /** US-58 · Hasta cuándo había plazo (`null` en las de cada N días y las puntuales). */
  dueBy: LocalDate | null
  /**
   * US-58 · Para cuándo era una de cada N días o una puntual (`null` en las de fin de semana y
   * en las puntuales sin fecha).
   */
  dueOn: LocalDate | null
  completedOn: LocalDate
  /** US-49 · Si se saltó a propósito en lugar de hacerla (`completedOn`, el día en que se saltó). */
  skipped?: boolean
}

/**
 * Una parte hecha (una fila de `task_part_completions`), con su peso al acabar la vuelta: si
 * se cambian los pesos a mitad de vuelta, la base de datos lo pone al día (US-51).
 */
export type DonePart = {
  taskId: string
  /** US-58 · Qué parte. */
  partId: string
  startsOn: LocalDate | null
  /** Hasta cuándo había plazo (`null` en las de cada N días y las puntuales). */
  dueBy: LocalDate | null
  weight: number
  /** El día en que se quitó la parte (US-51), o `null` si sigue en la tarea. */
  removedOn: LocalDate | null
  /** US-59 · El día en que se hizo. */
  completedOn: LocalDate
}

/**
 * US-58 · Una parte de una tarea del histórico, también las quitadas (US-51), con lo que tiene
 * ahora: lo de antes de cada cambio está en `PartPeriod`.
 */
export type HistoryPart = {
  id: string
  taskId: string
  name: string
  defaultKey: string | null
  weight: number
  position: number
  /** El día (en Madrid) en que se añadió. */
  createdOn: LocalDate
  /** El día en que se quitó, o `null` si sigue en la tarea. */
  removedOn: LocalDate | null
}

/**
 * US-58 · El nombre y el peso que tuvo una parte antes de cambiarlos (una fila de
 * `task_part_periods`): valieron hasta el día antes de `endsOn`.
 */
export type PartPeriod = {
  partId: string
  name: string
  defaultKey: string | null
  weight: number
  endsOn: LocalDate
}

/** US-58 · Las partes de las tareas del histórico y lo que tuvieron antes. */
export type PartHistory = { parts: HistoryPart[]; periods: PartPeriod[] }

/** US-58 · Para cuándo era una vuelta: su finde (el sábado), su fecha o sin fecha. */
export type RoundDue =
  | { kind: 'weekend'; saturday: LocalDate }
  | { kind: 'date'; day: LocalDate }
  | { kind: 'none' }

/**
 * US-58 · Una parte de una vuelta, como era al acabar la vuelta, y si se hizo; US-59 · y el
 * día en que se hizo (`null` si no se hizo o no se sabe: una vuelta marcada entera antes de
 * la US-39 no guardó sus partes).
 */
export type RoundPart = {
  id: string
  name: string
  defaultKey: string | null
  weight: number
  done: boolean
  doneOn: LocalDate | null
}

/**
 * US-58 · El detalle de una vuelta: para cuándo era, el día en que se hizo (`null` si no se
 * terminó), lo que se llevaba (en %) y sus partes, en su orden (vacío si la tarea no tenía).
 */
export type RoundDetail = { due: RoundDue; doneOn: LocalDate | null; percent: number; parts: RoundPart[] }

/** Cómo acabó una vuelta. Las parciales y las no completadas, con su finde (el sábado). */
export type RoundOutcome =
  | { status: 'completed' }
  | { status: 'partial'; percent: number; weekend: LocalDate }
  | { status: 'notCompleted'; weekend: LocalDate }
  // US-32 · El día en que se canceló la tarea.
  | { status: 'cancelled' }
  // US-49 · Saltada a propósito, el día en que se saltó; con su finde (el sábado), si es de fin
  // de semana.
  | { status: 'skipped'; weekend: LocalDate | null }

/**
 * Una tarea del histórico, también las canceladas (US-32): sus vueltas, hasta que se cancelaron.
 * `lastCompletedOn`: su última vuelta, la que se puede deshacer (US-43), si es de hace `UNDO_DAYS`
 * días o menos (US-63).
 */
export type HistoryTask = Pick<
  Task,
  'id' | 'name' | 'defaultKey' | 'frequency' | 'createdOn' | 'frequencySince' | 'lastCompletedOn' | 'cancelledOn'
> &
  /**
   * US-40 · Las partes hechas recientes (las de la vuelta en curso están siempre): de una
   * cancelada, las de la vuelta que se cerró al cancelarla.
   */
  Partial<Pick<Task, 'partCompletions'>>

/**
 * US-53 · Una frecuencia que tuvo una tarea antes de la actual (una fila de
 * `task_frequency_periods`): valió desde `startsOn` hasta el día antes de `endsOn`.
 */
export type FrequencyPeriod = {
  taskId: string
  frequency: Frequency
  startsOn: LocalDate
  endsOn: LocalDate
}

/**
 * Una vuelta del histórico. `undo`: si es la última vuelta completada de su tarea, de hace
 * `UNDO_DAYS` días o menos y, en una puntual, con su nombre libre, se puede deshacer («No la
 * hice», US-43 y US-63), con la vuelta (cuándo empezaba; `null` en una puntual). `restore`: es
 * la cancelación de la tarea, que se puede deshacer siempre («Reactivar», US-32 y US-63).
 */
export type HistoryEntry = {
  task: HistoryTask
  outcome: RoundOutcome
  /**
   * US-58 · El detalle de la vuelta. En la cancelación de una tarea (US-40), el de la vuelta
   * que se cerró al cancelarla, si la hay.
   */
  detail?: RoundDetail
  undo?: { startsOn: LocalDate | null }
  restore?: true
}

/** Lo de un día: las completadas ese día y las de fin de semana cuyo plazo acabó ese día. */
export type HistoryDay = { day: LocalDate; entries: HistoryEntry[] }

/**
 * US-63 · Hasta cuántos días después de hacerla se puede deshacer una vuelta completada («No
 * la hice»): hecha el sábado 5, hasta el sábado 12, incluido. Como en `undo_round`.
 */
export const UNDO_DAYS = 7

/**
 * US-63 · Si una vuelta hecha el día `doneOn` aún se puede deshacer hoy: hasta `UNDO_DAYS` días
 * después, ese día incluido. La pantalla lo vuelve a mirar con el día de hoy al día, por si
 * pasa la medianoche con el histórico abierto.
 */
export function withinUndoDays(doneOn: LocalDate, today: LocalDate): boolean {
  return doneOn >= addDays(today, -UNDO_DAYS)
}

/** Cuántos días se ven cada vez: las últimas 4 semanas, y «Ver más» carga 4 más. */
export const HISTORY_PAGE_DAYS = 28

/** Los días de la página `page` del histórico (0, la primera): de `from` a `to`, los dos incluidos. */
export function historyPage(today: LocalDate, page: number): { from: LocalDate; to: LocalDate } {
  const to = addDays(today, -page * HISTORY_PAGE_DAYS)
  return { from: addDays(to, -(HISTORY_PAGE_DAYS - 1)), to }
}

/**
 * Si puede haber algo antes de `from`: alguna tarea se creó antes. No hay vueltas anteriores a
 * la tarea (US-48), así que, si no, no hace falta «Ver más».
 */
export function hasOlderHistory(tasks: Pick<Task, 'createdOn'>[], from: LocalDate): boolean {
  return tasks.some((task) => task.createdOn < from)
}

// En un mismo día, primero las completadas, luego las parciales y luego las no completadas.
const STATUS_ORDER: Record<RoundOutcome['status'], number> = {
  completed: 0,
  partial: 1,
  skipped: 2,
  notCompleted: 3,
  cancelled: 4,
}

/**
 * El histórico de los días de `from` a `to`, de lo más reciente a lo más antiguo; dentro de
 * cada día, por estado y en el orden de las tareas (`tasks`). Solo de esas tareas (también las
 * canceladas, US-32, con sus vueltas hasta el día en que se cancelaron): las que no se pasan no
 * salen.
 * - **Completadas:** cada vuelta terminada, el día en que se terminó.
 * - **Parciales:** cada vuelta de fin de semana con alguna parte hecha que no se terminó, el
 *   día en que acabó su plazo (el viernes), con la suma de los pesos de sus partes hechas al
 *   acabar la vuelta, como se veía en la lista: sin las que se quitaron en esa misma vuelta.
 *   Salvo la que se cerró al cancelar la tarea (US-40), que va en su «Cancelada».
 * - **No completadas:** cada vuelta de fin de semana sin nada hecho, el día en que acabó su
 *   plazo, según el calendario de la tarea: el que tiene ahora y, si se le ha cambiado la
 *   frecuencia (US-53), el de cada una de antes (`periods`), en los días en que valió. Una
 *   vuelta que se hizo dentro de ese finde, aunque fuera con otra frecuencia, no sale.
 * - **Canceladas** (US-32): el día en que se canceló la tarea, con su vuelta en curso ese día
 *   (US-40, `closedRounds()`), si había empezado o tenía partes hechas.
 * Las vueltas de fin de semana salen cuando su plazo ya ha pasado (antes de `today`), como en
 * la lista: hasta entonces, siguen ahí. `rounds` y `parts` tienen que incluir las de las vueltas
 * cuyo plazo acaba entre `from` y `to` (las de la semana anterior a `from`, en adelante).
 */
export function historyDays(
  tasks: HistoryTask[],
  rounds: CompletedRound[],
  parts: DonePart[],
  from: LocalDate,
  to: LocalDate,
  today: LocalDate,
  periods: FrequencyPeriod[] = [],
  partHistory: PartHistory = { parts: [], periods: [] },
): HistoryDay[] {
  const range = { from, to, today }
  const completed = new Set(rounds.map((round) => roundKey(round.taskId, round.startsOn)))
  // US-40 · La vuelta en curso de cada tarea cancelada se cierra con «Cancelada»: no sale
  // después como parcial.
  const closed = closedRounds(tasks)
  const closedKeys = new Set([...closed].map(([taskId, round]) => roundKey(taskId, round.startsOn)))
  const { entries: partial, withParts } = partialRounds(parts, completed, closedKeys, range)
  const found = [
    ...completedRounds(rounds, range),
    ...partial,
    ...notCompletedRounds(tasks, periods, rounds, completed, withParts, range),
    ...cancelledTasks(tasks, closed, range),
  ]
  return groupByDay(found, tasks, new RoundDetails(parts, partHistory), today)
}

/**
 * Una vuelta del histórico, antes de agruparlas por día: de qué tarea, qué día y cómo acabó (y,
 * en las completadas, cuándo empezaba).
 */
type FoundRound = {
  taskId: string
  day: LocalDate
  outcome: RoundOutcome
  startsOn?: LocalDate | null
  /** US-58 · En las completadas, la vuelta guardada, para su detalle. */
  round?: CompletedRound
  /** US-40 · En la cancelación de una tarea, la vuelta que se cerró al cancelarla, si la hay. */
  closed?: ClosedRound
}

/**
 * US-40 · La vuelta en curso de una tarea cuando se canceló: cuándo empezaba, para cuándo era y
 * qué partes se habían hecho.
 */
type ClosedRound = Round & { due: RoundDue; done: Map<string, LocalDate> }

/** Los días del histórico que se piden (`from` a `to`) y hoy. */
type HistoryRange = { from: LocalDate; to: LocalDate; today: LocalDate }

/** La clave de una vuelta: su tarea y desde cuándo tocaba. */
function roundKey(taskId: string, startsOn: LocalDate | null): string {
  return `${taskId}|${startsOn}`
}

function inRange(day: LocalDate, { from, to }: HistoryRange): boolean {
  return day >= from && day <= to
}

/**
 * Las completadas: cada vuelta terminada, el día en que se terminó. US-49 · Las saltadas, el día
 * en que se saltaron.
 */
function completedRounds(rounds: CompletedRound[], range: HistoryRange): FoundRound[] {
  return rounds
    .filter((round) => inRange(round.completedOn, range))
    .map((round) => ({
      taskId: round.taskId,
      day: round.completedOn,
      outcome: round.skipped
        ? { status: 'skipped', weekend: round.dueBy !== null ? round.startsOn : null }
        : { status: 'completed' },
      startsOn: round.startsOn,
      round,
    }))
}

/**
 * Las parciales: las vueltas de fin de semana con alguna parte hecha que no se terminaron, el
 * día en que acabó su plazo. Las que no tienen plazo siguen en la lista hasta que se terminan:
 * solo llegan al histórico como completadas. También devuelve qué vueltas tienen alguna parte
 * hecha (`withParts`), que ya no salen como no completadas.
 */
function partialRounds(
  parts: DonePart[],
  completed: Set<string>,
  closed: Set<string>,
  range: HistoryRange,
): { entries: FoundRound[]; withParts: Set<string> } {
  const withParts = new Set<string>()
  const partial = new Map<string, { taskId: string; weekend: LocalDate; dueBy: LocalDate; percent: number }>()
  for (const part of parts) {
    // Quitada en esa vuelta (o antes de que acabe): ya no cuenta, como en la lista.
    if (part.removedOn !== null && (part.dueBy === null || part.removedOn <= part.dueBy)) continue
    const key = roundKey(part.taskId, part.startsOn)
    withParts.add(key)
    if (part.startsOn === null || part.dueBy === null) continue
    if (part.dueBy >= range.today || !inRange(part.dueBy, range) || completed.has(key) || closed.has(key)) continue
    const round = partial.get(key) ?? { taskId: part.taskId, weekend: part.startsOn, dueBy: part.dueBy, percent: 0 }
    partial.set(key, { ...round, percent: round.percent + part.weight })
  }
  const entries = [...partial.values()].map(
    (round): FoundRound => ({
      taskId: round.taskId,
      day: round.dueBy,
      outcome: { status: 'partial', percent: round.percent, weekend: round.weekend },
    }),
  )
  return { entries, withParts }
}

/**
 * Las no completadas: las vueltas de fin de semana sin nada hecho, el día en que acabó su
 * plazo, según cada frecuencia de la tarea: la de ahora y las de antes (US-53), en los días en
 * que valieron. Una vuelta que se hizo dentro de ese finde, aunque fuera con otra frecuencia,
 * no sale, y un mismo finde de dos frecuencias (cambiada en domingo a otra de fin de semana
 * desde ese finde) sale una vez.
 */
function notCompletedRounds(
  tasks: HistoryTask[],
  periods: FrequencyPeriod[],
  rounds: CompletedRound[],
  completed: Set<string>,
  withParts: Set<string>,
  { from, to, today }: HistoryRange,
): FoundRound[] {
  const calendars = [
    // US-32 · De una cancelada, solo las que habían pasado de plazo el día en que se canceló.
    ...tasks.map((task) => ({ taskId: task.id, task, before: task.cancelledOn ?? undefined })),
    ...periods.map((period) => ({
      taskId: period.taskId,
      task: { frequency: period.frequency, frequencySince: period.startsOn },
      before: period.endsOn,
    })),
  ]
  const seen = new Set<string>()
  const found: FoundRound[] = []
  for (const { taskId, task, before } of calendars) {
    for (const round of pastWeekendRounds(task, from, to, today, before)) {
      // `pastWeekendRounds()` solo da vueltas con fecha y plazo.
      const startsOn = round.startsOn as LocalDate
      const dueBy = round.dueBy as LocalDate
      const key = roundKey(taskId, startsOn)
      if (completed.has(key) || withParts.has(key) || seen.has(key)) continue
      const doneThatWeekend = rounds.some(
        (done) => done.taskId === taskId && done.completedOn >= startsOn && done.completedOn <= dueBy,
      )
      if (doneThatWeekend) continue
      seen.add(key)
      found.push({ taskId, day: dueBy, outcome: { status: 'notCompleted', weekend: startsOn } })
    }
  }
  return found
}

/**
 * US-32 · Las tareas canceladas, el día en que se cancelaron. US-40 · Con la vuelta que se
 * cerró al cancelarlas, si la hay.
 */
function cancelledTasks(
  tasks: HistoryTask[],
  closed: Map<string, ClosedRound>,
  range: HistoryRange,
): FoundRound[] {
  return tasks.flatMap((task) =>
    task.cancelledOn !== null && inRange(task.cancelledOn, range)
      ? [
          {
            taskId: task.id,
            day: task.cancelledOn,
            outcome: { status: 'cancelled' } as RoundOutcome,
            closed: closed.get(task.id),
          },
        ]
      : [],
  )
}

/**
 * US-40 · La vuelta en curso de cada tarea cancelada el día en que se canceló (`currentRound()`
 * de ese día): la que tocaba o iba retrasada, o una que aún no tocaba pero ya tenía partes
 * hechas. Una que aún no había empezado y sin nada hecho (por ejemplo, la del finde siguiente
 * de una hecha este finde) no cuenta: no hay vuelta que cerrar.
 */
function closedRounds(tasks: HistoryTask[]): Map<string, ClosedRound> {
  const closed = new Map<string, ClosedRound>()
  for (const task of tasks) {
    if (task.cancelledOn === null) continue
    const round = currentRound(task, task.cancelledOn)
    if (round === null) continue
    // Las partes hechas, con el día en que se hizo cada una (US-59).
    const done = new Map(
      (task.partCompletions ?? [])
        .filter((completion) => completion.startsOn === round.startsOn)
        .map((completion) => [completion.partId, completion.completedOn]),
    )
    // Si ya tocaba ese día: según el día en que tocaba (el elegido en las de cada N días, US-41
    // y US-50, o la fecha de una puntual, US-38); una puntual sin fecha está siempre por hacer.
    const dueOn = dueDate(task.frequency, round)
    const started = dueOn === null || dueOn <= task.cancelledOn
    if (!started && done.size === 0) continue
    const due: RoundDue =
      isWeekend(task.frequency) && round.startsOn !== null
        ? { kind: 'weekend', saturday: round.startsOn }
        : dueOn !== null
          ? { kind: 'date', day: dueOn }
          : { kind: 'none' }
    closed.set(task.id, { ...round, due, done })
  }
  return closed
}

/**
 * US-58 · El detalle de cada vuelta. La vuelta acaba (el día E) el día en que se terminó o, si
 * no se terminó, el último día de su plazo (en la cancelación, US-40, el día en que se
 * canceló); sus partes son las que tenía la tarea ese día (las
 * añadidas hasta E y no quitadas hasta E, como el % de las parciales), con el nombre y el peso
 * de ese día. Las hechas, con el peso guardado al hacerlas (que la base de datos pone al día si
 * se cambian los pesos en esa vuelta, US-31), también si se añadieron después de E (una vuelta
 * marcada en otro día, US-46). En una completada salen solo sus partes hechas;
 * si no tiene ninguna guardada (se marcó entera antes de la US-39), todas, como hechas.
 */
class RoundDetails {
  private readonly partsByTask = new Map<string, HistoryPart[]>()
  private readonly periodsByPart = new Map<string, PartPeriod[]>()
  private readonly doneByRound = new Map<string, Map<string, DonePart>>()

  constructor(done: DonePart[], { parts, periods }: PartHistory) {
    for (const part of [...parts].sort((a, b) => a.position - b.position)) {
      const list = this.partsByTask.get(part.taskId) ?? []
      list.push(part)
      this.partsByTask.set(part.taskId, list)
    }
    for (const period of [...periods].sort((a, b) => (a.endsOn < b.endsOn ? -1 : a.endsOn > b.endsOn ? 1 : 0))) {
      const list = this.periodsByPart.get(period.partId) ?? []
      list.push(period)
      this.periodsByPart.set(period.partId, list)
    }
    for (const part of done) {
      const key = roundKey(part.taskId, part.startsOn)
      const round = this.doneByRound.get(key) ?? new Map<string, DonePart>()
      round.set(part.partId, part)
      this.doneByRound.set(key, round)
    }
  }

  of({ taskId, day, outcome, round, closed }: FoundRound): RoundDetail | undefined {
    switch (outcome.status) {
      case 'cancelled': {
        // US-40 · La vuelta que se cerró al cancelarla, como era ese día.
        if (!closed) return undefined
        const parts = this.partsOn(
          taskId,
          day,
          new Map([...closed.done].map(([partId, completedOn]) => [partId, { completedOn }])),
        )
        const percent = parts.filter((part) => part.done).reduce((sum, part) => sum + part.weight, 0)
        return { due: closed.due, doneOn: null, percent, parts }
      }
      case 'completed': {
        const startsOn = round?.startsOn ?? null
        const due: RoundDue =
          round?.dueBy != null && startsOn !== null
            ? { kind: 'weekend', saturday: startsOn }
            : round?.dueOn != null
              ? { kind: 'date', day: round.dueOn }
              : { kind: 'none' }
        const done = this.doneByRound.get(roundKey(taskId, startsOn))
        const parts = this.partsOn(taskId, day, done)
        return {
          due,
          doneOn: day,
          percent: 100,
          parts: done?.size ? parts.filter((part) => part.done) : parts.map((part) => ({ ...part, done: true })),
        }
      }
      case 'skipped': {
        // US-49 · Como una parcial: sus partes, hechas o no, y lo que se llevaba al saltarla.
        const startsOn = round?.startsOn ?? null
        const due: RoundDue =
          outcome.weekend !== null
            ? { kind: 'weekend', saturday: outcome.weekend }
            : round?.dueOn != null
              ? { kind: 'date', day: round.dueOn }
              : { kind: 'none' }
        const parts = this.partsOn(taskId, day, this.doneByRound.get(roundKey(taskId, startsOn)))
        const percent = parts.filter((part) => part.done).reduce((sum, part) => sum + part.weight, 0)
        return { due, doneOn: null, percent, parts }
      }
      case 'partial':
      case 'notCompleted':
        return {
          due: { kind: 'weekend', saturday: outcome.weekend },
          doneOn: null,
          percent: outcome.status === 'partial' ? outcome.percent : 0,
          parts: this.partsOn(taskId, day, this.doneByRound.get(roundKey(taskId, outcome.weekend))),
        }
    }
  }

  /** Las partes de la tarea el día `end`, como eran ese día, y si se hicieron en la vuelta. */
  private partsOn(
    taskId: string,
    end: LocalDate,
    done: Map<string, { weight?: number; completedOn: LocalDate }> | undefined,
  ): RoundPart[] {
    return (this.partsByTask.get(taskId) ?? [])
      // Una parte hecha en la vuelta sale aunque se añadiera después de `end`: con «Marcar en
      // otro día» (US-46), la vuelta se termina un día anterior con todas sus partes.
      .filter(
        (part) =>
          (part.createdOn <= end || done?.has(part.id)) && (part.removedOn === null || part.removedOn > end),
      )
      .map((part) => {
        // Lo del primer periodo que acaba después de `end`; si no hay, lo de ahora.
        const then = this.periodsByPart.get(part.id)?.find((period) => period.endsOn > end) ?? part
        const doneThen = done?.get(part.id)
        return {
          id: part.id,
          name: then.name,
          defaultKey: then.defaultKey,
          // El peso guardado al hacerla, si se sabe; si no (US-40), el de ese día.
          weight: doneThen?.weight ?? then.weight,
          done: doneThen !== undefined,
          doneOn: doneThen?.completedOn ?? null,
        }
      })
  }
}

/**
 * Agrupa las vueltas por día, de lo más reciente a lo más antiguo; dentro de cada día, por
 * estado y en el orden de las tareas. Solo de esas tareas: las que no se pasan no salen.
 */
function groupByDay(
  found: FoundRound[],
  tasks: HistoryTask[],
  details: RoundDetails,
  today: LocalDate,
): HistoryDay[] {
  const byId = new Map(tasks.map((task, position) => [task.id, { task, position }]))
  const items = found.flatMap((item) => {
    const { taskId, day, outcome, startsOn } = item
    const known = byId.get(taskId)
    if (!known) return []
    // US-43 · La última vuelta completada de la tarea se puede deshacer (si no está cancelada).
    // US-63 · Solo hasta 7 días después de hacerla, y una puntual no si otra tarea de la lista
    // tiene su nombre (no podría volver a la lista). US-32 · Su cancelación, siempre. US-49 · Y
    // la última vuelta saltada, con las mismas reglas.
    const last =
      (outcome.status === 'completed' || outcome.status === 'skipped') &&
      known.task.lastCompletedOn === day &&
      known.task.cancelledOn === null &&
      withinUndoDays(day, today) &&
      !(startsOn === null && known.task.frequency.kind === 'oneOff' && nameTaken(known.task, tasks))
    const detail = details.of(item)
    const entry: HistoryEntry = last
      ? { task: known.task, outcome, detail, undo: { startsOn: startsOn ?? null } }
      : outcome.status === 'cancelled'
        ? { task: known.task, outcome, ...(detail && { detail }), restore: true }
        : { task: known.task, outcome, detail }
    return [{ day, position: known.position, entry }]
  })
  items.sort(
    (a, b) =>
      (a.day < b.day ? 1 : a.day > b.day ? -1 : 0) ||
      STATUS_ORDER[a.entry.outcome.status] - STATUS_ORDER[b.entry.outcome.status] ||
      a.position - b.position,
  )
  const days: HistoryDay[] = []
  for (const item of items) {
    const last = days[days.length - 1]
    if (last?.day === item.day) last.entries.push(item.entry)
    else days.push({ day: item.day, entries: [item.entry] })
  }
  return days
}

/**
 * US-63 · Si otra tarea de «Qué toca» tiene el nombre de esta: sin las canceladas ni las
 * puntuales ya hechas, que no salen en la lista (como en la base de datos).
 */
function nameTaken(task: HistoryTask, tasks: HistoryTask[]): boolean {
  return tasks.some(
    (other) =>
      other.id !== task.id && other.cancelledOn === null && blocksItsName(other) && sameTaskName(other.name, task.name),
  )
}

/** El título de un día: «Hoy», «Ayer» o «Sábado 21 de noviembre». */
export function describeHistoryDay(day: LocalDate, today: LocalDate, language: Language): string {
  const text = HISTORY_TEXTS[language]
  if (day === today) return text.today
  if (day === addDays(today, -1)) return text.yesterday
  const date = formatLongDate(day, language)
  return date.charAt(0).toUpperCase() + date.slice(1)
}

/** «Completada», «Parcial» o «No completada». El % de una parcial sale en su barra (US-58). */
export function describeOutcome(outcome: RoundOutcome, language: Language): string {
  const text = HISTORY_TEXTS[language]
  switch (outcome.status) {
    case 'completed':
      return text.completed
    case 'partial':
      return text.partial
    case 'notCompleted':
      return text.notCompleted
    case 'cancelled':
      return text.cancelled
    case 'skipped':
      return text.skipped
  }
}

/** El finde de una vuelta por su sábado: «Finde del 14-15 nov», «Finde del 31 oct-1 nov». */
export function describeWeekendDays(saturday: LocalDate, language: Language): string {
  const sunday = addDays(saturday, 1)
  const sameMonth = saturday.slice(0, 7) === sunday.slice(0, 7)
  const first = sameMonth ? String(Number(saturday.slice(8))) : formatDayMonth(saturday, language)
  return HISTORY_TEXTS[language].weekend(`${first}-${formatDayMonth(sunday, language)}`)
}

/**
 * US-58 · Para cuándo era una vuelta: «Finde del 14-15 nov», «jue 3 dic» o «Sin fecha».
 */
export function describeRoundDue(due: RoundDue, language: Language): string {
  switch (due.kind) {
    case 'weekend':
      return describeWeekendDays(due.saturday, language)
    case 'date':
      return formatShortDate(due.day, language)
    case 'none':
      return HISTORY_TEXTS[language].noDate
  }
}

const HISTORY_TEXTS = {
  es: {
    today: 'Hoy',
    yesterday: 'Ayer',
    completed: 'Completada',
    cancelled: 'Cancelada',
    skipped: 'Saltada',
    partial: 'Parcial',
    noDate: 'Sin fecha',
    notCompleted: 'No completada',
    weekend: (days: string) => `Finde del ${days}`,
  },
  en: {
    today: 'Today',
    yesterday: 'Yesterday',
    completed: 'Completed',
    cancelled: 'Cancelled',
    skipped: 'Skipped',
    partial: 'Partial',
    noDate: 'No date',
    notCompleted: 'Not completed',
    weekend: (days: string) => `Weekend of ${days}`,
  },
} satisfies Record<Language, unknown>
