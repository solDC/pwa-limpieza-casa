// US-39 · El progreso de una vuelta: qué partes están hechas y cuánto suman. TypeScript puro.

import type { Round } from './frequency'
import type { LocalDate, Task, TaskPart } from './task'

export type RoundProgress = {
  /** La suma de los pesos de las partes hechas en la vuelta, en %. */
  percent: number
  /**
   * Las partes de la tarea, en su orden, y si están hechas en la vuelta: el día en que se hizo
   * cada una (US-59), o `null` si no está hecha.
   */
  parts: { part: TaskPart; done: boolean; doneOn: LocalDate | null }[]
  /** Las que faltan. */
  remaining: TaskPart[]
}

/** Las partes hechas en esa vuelta (la de su sábado o, en una puntual, la sin fecha). */
export function roundCompletions(task: { partCompletions?: Task['partCompletions'] }, round: Pick<Round, 'startsOn'>) {
  return (task.partCompletions ?? []).filter((completion) => completion.startsOn === round.startsOn)
}

/** Las partes hechas en esa vuelta, con el día en que se hizo cada una (US-59), por su id. */
export function doneInRound(
  task: { partCompletions?: Task['partCompletions'] },
  round: Pick<Round, 'startsOn'>,
): Map<string, LocalDate> {
  return new Map(roundCompletions(task, round).map((completion) => [completion.partId, completion.completedOn]))
}

/** Cuánto suman, en %, las partes hechas. */
export function donePercent(parts: { done: boolean; weight: number }[]): number {
  return parts.reduce((sum, part) => sum + (part.done ? part.weight : 0), 0)
}

/**
 * Cuánto se lleva de esa vuelta. Cuenta con los pesos que tienen las partes ahora: los que
 * tenían el día en que se hicieron los guarda la base de datos, para las vueltas pasadas.
 */
export function roundProgress(
  task: Pick<Task, 'parts' | 'partCompletions'>,
  round: Round,
): RoundProgress {
  const done = doneInRound(task, round)
  const parts = task.parts.map((part) => ({ part, done: done.has(part.id), doneOn: done.get(part.id) ?? null }))
  return {
    percent: donePercent(parts.map((item) => ({ done: item.done, weight: item.part.weight }))),
    parts,
    remaining: parts.filter((item) => !item.done).map((item) => item.part),
  }
}

/**
 * La tarea después de marcar esas partes en la vuelta, el día `completedOn`. Si ya están
 * todas, la vuelta queda terminada el día de la última parte hecha (lo mismo que hace la base
 * de datos): ese día, si no hay otra hecha después (US-59).
 */
export function withPartsDone(
  task: Task,
  round: Round,
  partIds: string[],
  completedOn: LocalDate,
): Task {
  const partCompletions = [
    ...task.partCompletions,
    ...partIds.map((partId) => ({ partId, startsOn: round.startsOn, completedOn })),
  ]
  const allDone = roundProgress({ parts: task.parts, partCompletions }, round).remaining.length === 0
  const withParts = { ...task, partCompletions }
  if (!allDone) return withParts
  // US-59 · Las partes pueden marcarse en un día anterior: la vuelta se termina el día de la
  // última parte hecha (de las que tiene la tarea), no el de la que se acaba de marcar.
  const taskPartIds = new Set(task.parts.map((part) => part.id))
  const lastDay = roundCompletions({ partCompletions }, round)
    .filter((completion) => taskPartIds.has(completion.partId))
    .reduce((last, completion) => (completion.completedOn > last ? completion.completedOn : last), completedOn)
  return withRoundDone(withParts, lastDay)
}

/**
 * US-44 · La tarea después de deshacer una parte hecha en esa vuelta: vuelve a estar sin
 * hacer, y el progreso baja su peso. Las vueltas terminadas no se deshacen así (se deshacen
 * enteras, US-43): esta vuelta está abierta.
 */
export function withPartUndone<T extends Pick<Task, 'partCompletions'>>(task: T, round: Round, partId: string): T {
  return {
    ...task,
    partCompletions: task.partCompletions.filter(
      (completion) => !(completion.partId === partId && completion.startsOn === round.startsOn),
    ),
  }
}

/**
 * La tarea después de terminar su vuelta ese día (la tarea entera o su última parte): la
 * próxima vez se cuenta desde ese día. En las de cada N días, se olvida el día elegido para
 * la próxima vez (US-41), como hace la base de datos.
 */
export function withRoundDone(task: Task, completedOn: LocalDate): Task {
  const { frequency } = task
  return {
    ...task,
    lastCompletedOn: completedOn,
    lastRoundOn: completedOn,
    frequency: frequency.kind === 'interval' ? { ...frequency, nextDueOn: null } : frequency,
  }
}
