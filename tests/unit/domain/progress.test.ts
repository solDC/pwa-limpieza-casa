import { describe, expect, it } from 'vitest'
import type { Round } from '../../../src/domain/frequency'
import { roundProgress, withPartUndone, withPartsDone, withRoundDone } from '../../../src/domain/progress'
import type { Task } from '../../../src/domain/task'

// US-39 · Marcar una parte como hecha (#57) y US-41 · Cambiar cuándo toca la próxima vez (#59)

const weekend: Round = { startsOn: '2026-11-14', dueBy: '2026-11-20' }

const surfaces = (partCompletions: Task['partCompletions'] = []): Task => ({
  id: 'task',
  householdId: 'home',
  name: 'Superficies',
  defaultKey: null,
  frequency: { kind: 'weekendWeekly', startOn: null },
  parts: [
    { id: 'kitchen', name: 'Cocina', defaultKey: null, weight: 50 },
    { id: 'living', name: 'Salón', defaultKey: null, weight: 25 },
    { id: 'bedroom', name: 'Dormitorio', defaultKey: null, weight: 25 },
  ],
  createdOn: '2026-10-01',
  frequencySince: '2026-10-01',
  cancelledOn: null,
  lastCompletedOn: null,
  partCompletions,
})

const names = (parts: { name: string }[]) => parts.map((part) => part.name)

describe('roundProgress: cuánto llevo de la vuelta', () => {
  it('sin partes hechas, 0 % y faltan todas', () => {
    const progress = roundProgress(surfaces(), weekend)
    expect(progress.percent).toBe(0)
    expect(progress.parts.map((item) => item.done)).toEqual([false, false, false])
    expect(names(progress.remaining)).toEqual(['Cocina', 'Salón', 'Dormitorio'])
  })

  it('US-59 · cada parte hecha, con el día en que se hizo; las que faltan, sin día', () => {
    const progress = roundProgress(
      surfaces([
        { partId: 'kitchen', startsOn: '2026-11-14', completedOn: '2026-11-14' },
        { partId: 'bedroom', startsOn: '2026-11-14', completedOn: '2026-11-16' },
        // De la vuelta anterior: no cuenta.
        { partId: 'living', startsOn: '2026-11-07', completedOn: '2026-11-08' },
      ]),
      weekend,
    )
    expect(progress.parts.map((item) => item.doneOn)).toEqual(['2026-11-14', null, '2026-11-16'])
  })

  it('suma los pesos de las partes hechas en esta vuelta', () => {
    const progress = roundProgress(
      surfaces([
        { partId: 'kitchen', startsOn: '2026-11-14', completedOn: '2026-11-14' },
        { partId: 'bedroom', startsOn: '2026-11-14', completedOn: '2026-11-14' },
      ]),
      weekend,
    )
    expect(progress.percent).toBe(75)
    expect(progress.parts.map((item) => item.done)).toEqual([true, false, true])
    expect(names(progress.remaining)).toEqual(['Salón'])
  })

  it('las partes hechas en otra vuelta no cuentan', () => {
    const progress = roundProgress(surfaces([{ partId: 'kitchen', startsOn: '2026-11-07', completedOn: '2026-11-07' }]), weekend)
    expect(progress.percent).toBe(0)
    expect(progress.remaining).toHaveLength(3)
  })

  it('en una puntual, la vuelta no tiene fecha', () => {
    const noDate: Round = { startsOn: null, dueBy: null }
    const task = surfaces([
      { partId: 'living', startsOn: null, completedOn: '2026-11-14' },
      { partId: 'kitchen', startsOn: '2026-11-14', completedOn: '2026-11-14' },
    ])
    expect(roundProgress(task, noDate).percent).toBe(25)
  })

  it('cuenta con los pesos de ahora, y cada parte una sola vez', () => {
    const task = surfaces([
      { partId: 'kitchen', startsOn: '2026-11-14', completedOn: '2026-11-14' },
      { partId: 'kitchen', startsOn: '2026-11-14', completedOn: '2026-11-14' },
      { partId: 'ya-no-existe', startsOn: '2026-11-14', completedOn: '2026-11-14' },
    ])
    expect(roundProgress(task, weekend).percent).toBe(50)
  })

  it('una tarea sin partes no tiene progreso', () => {
    const progress = roundProgress({ parts: [], partCompletions: [] }, weekend)
    expect(progress).toEqual({ percent: 0, parts: [], remaining: [] })
  })
})

describe('withPartsDone: la tarea después de marcar partes', () => {
  it('apunta las partes en la vuelta; si faltan otras, la vuelta sigue en curso', () => {
    const task = withPartsDone(surfaces(), weekend, ['kitchen'], '2026-11-14')
    expect(roundProgress(task, weekend).percent).toBe(50)
    expect(task.lastCompletedOn).toBeNull()
  })

  it('al marcar la última, la vuelta queda terminada ese día', () => {
    let task = withPartsDone(surfaces(), weekend, ['kitchen'], '2026-11-14')
    task = withPartsDone(task, weekend, ['living', 'bedroom'], '2026-11-15')
    expect(task.lastCompletedOn).toBe('2026-11-15')
  })

  it('al marcar la última en un día anterior, la vuelta queda terminada el día de la última hecha (US-59)', () => {
    let task = withPartsDone(surfaces(), weekend, ['kitchen'], '2026-11-17')
    task = withPartsDone(task, weekend, ['living', 'bedroom'], '2026-11-15')
    expect(task.lastCompletedOn).toBe('2026-11-17')
    expect(task.lastRoundOn).toBe('2026-11-17')
  })

  it('la última hecha es de las partes que tiene la tarea: no cuenta una quitada (US-59)', () => {
    // «old», quitada, se hizo después que las demás: no cambia el día de la vuelta.
    let task = surfaces([{ partId: 'old', startsOn: weekend.startsOn, completedOn: '2026-11-19' }])
    task = withPartsDone(task, weekend, ['kitchen', 'living', 'bedroom'], '2026-11-15')
    expect(task.lastCompletedOn).toBe('2026-11-15')
  })

  it('no cambia la tarea que recibe', () => {
    const task = surfaces()
    withPartsDone(task, weekend, ['kitchen', 'living', 'bedroom'], '2026-11-14')
    expect(task).toEqual(surfaces())
  })
})

describe('withPartUndone: la tarea después de deshacer una parte (US-44)', () => {
  it('la parte vuelve a estar sin hacer en esa vuelta y el progreso baja su peso', () => {
    let task = withPartsDone(surfaces(), weekend, ['kitchen', 'living'], '2026-11-14')
    expect(roundProgress(task, weekend).percent).toBe(75)
    task = withPartUndone(task, weekend, 'kitchen')
    expect(roundProgress(task, weekend).percent).toBe(25)
    expect(roundProgress(task, weekend).remaining.map((part) => part.id)).toEqual(['kitchen', 'bedroom'])
  })

  it('solo en esa vuelta: la misma parte hecha en otra vuelta sigue hecha', () => {
    const task = surfaces([
      { partId: 'kitchen', startsOn: '2026-11-07', completedOn: '2026-11-07' },
      { partId: 'kitchen', startsOn: '2026-11-14', completedOn: '2026-11-14' },
    ])
    const undone = withPartUndone(task, weekend, 'kitchen')
    expect(undone.partCompletions).toEqual([{ partId: 'kitchen', startsOn: '2026-11-07', completedOn: '2026-11-07' }])
  })
})

describe('withRoundDone: la tarea después de terminar la vuelta', () => {
  // Cocina a fondo, cada 7 días, pasada al 25 nov (US-41).
  const kitchen = (): Task => ({
    ...surfaces(),
    name: 'Cocina a fondo',
    frequency: { kind: 'interval', days: 7, nextDueOn: '2026-11-25' },
  })
  const interval: Round = { startsOn: '2026-10-01', dueBy: null }

  it('apunta el día en que se terminó', () => {
    expect(withRoundDone(surfaces(), '2026-11-15').lastCompletedOn).toBe('2026-11-15')
  })

  it('olvida el día elegido para la próxima vez: la siguiente se cuenta desde hoy (US-41)', () => {
    expect(withRoundDone(kitchen(), '2026-11-15').frequency).toEqual({
      kind: 'interval',
      days: 7,
      nextDueOn: null,
    })
  })

  it('también al marcar la última parte', () => {
    const task = withPartsDone(kitchen(), interval, ['kitchen', 'living', 'bedroom'], '2026-11-15')
    expect(task.lastCompletedOn).toBe('2026-11-15')
    expect(task.frequency).toEqual({ kind: 'interval', days: 7, nextDueOn: null })
  })

  it('con partes por hacer, el día elegido se mantiene', () => {
    const task = withPartsDone(kitchen(), interval, ['kitchen'], '2026-11-15')
    expect(task.frequency).toEqual(kitchen().frequency)
  })
})
