// US-58 · El detalle de cada vuelta del histórico: para cuándo era, el día en que se hizo y sus
// partes, como eran el día en que acabó la vuelta. TypeScript puro.

import { roundDue } from './frequency'
import type {
  DonePart,
  FoundRound,
  HistoryPart,
  PartHistory,
  PartPeriod,
  RoundDetail,
  RoundPart,
} from './history'
import { donePercent } from './progress'
import type { LocalDate } from './task'

/** La clave de una vuelta: su tarea y desde cuándo tocaba. */
export function roundKey(taskId: string, startsOn: LocalDate | null): string {
  return `${taskId}|${startsOn}`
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
export class RoundDetails {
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
        const percent = donePercent(parts)
        return { due: closed.due, doneOn: null, percent, parts }
      }
      case 'completed': {
        const startsOn = round?.startsOn ?? null
        const due = roundDue(round?.dueBy != null ? startsOn : null, round?.dueOn ?? null)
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
        const due = roundDue(outcome.weekend, round?.dueOn ?? null)
        const parts = this.partsOn(taskId, day, this.doneByRound.get(roundKey(taskId, startsOn)))
        const percent = donePercent(parts)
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
