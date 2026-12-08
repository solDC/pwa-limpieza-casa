import { describe, expect, it } from 'vitest'
import { currentRound } from '../../../src/domain/frequency'
import { canSkip, nextDueAfterSkip } from '../../../src/domain/skip'
import type { Frequency, Task } from '../../../src/domain/task'

// US-49 · Saltarse una vuelta (#72): cuándo se puede saltar y cuándo vuelve a tocar.
// Diciembre de 2026: el sábado 5, el miércoles 9, el viernes 11, el sábado 12.

const task = (frequency: Frequency, changes: Partial<Task> = {}): Task => ({
  id: 'task',
  householdId: 'home',
  name: 'Tarea',
  defaultKey: null,
  frequency,
  parts: [],
  createdOn: '2026-10-01',
  frequencySince: '2026-10-01',
  cancelledOn: null,
  lastCompletedOn: null,
  partCompletions: [],
  ...changes,
})

const weekly: Frequency = { kind: 'weekendWeekly', startOn: null }
const biweekly: Frequency = { kind: 'weekendBiweekly', startOn: '2026-11-21' }
const bathroom: Frequency = { kind: 'interval', days: 3, nextDueOn: null }
const oneOff: Frequency = { kind: 'oneOff', dueOn: null }

/** Si se puede saltar ese día la vuelta que muestra la lista. */
function skippable(t: Task, today: string): boolean {
  const round = currentRound(t, today)
  return round !== null && canSkip(t, round, today)
}

describe('canSkip: cuándo sale «Saltar esta vez»', () => {
  it('una de fin de semana, durante su vuelta: del sábado al viernes (también con retraso)', () => {
    expect(skippable(task(weekly, { lastCompletedOn: '2026-11-29' }), '2026-12-05')).toBe(true)
    expect(skippable(task(weekly, { lastCompletedOn: '2026-11-29' }), '2026-12-09')).toBe(true)
    expect(skippable(task(weekly, { lastCompletedOn: '2026-11-29' }), '2026-12-11')).toBe(true)
  })

  it('no una de fin de semana ya hecha este finde: la vuelta que sale es la siguiente, que aún no toca', () => {
    expect(skippable(task(weekly, { lastCompletedOn: '2026-12-05' }), '2026-12-09')).toBe(false)
  })

  it('una de cada 15 días, en su semana; en la que no toca, no', () => {
    expect(skippable(task(biweekly), '2026-12-05')).toBe(true)
    expect(skippable(task(biweekly, { lastCompletedOn: '2026-12-05' }), '2026-12-09')).toBe(false)
    expect(skippable(task(biweekly), '2026-12-12')).toBe(false)
  })

  it('una de cada N días, desde el día en que toca (también con retraso), no antes', () => {
    expect(skippable(task(bathroom, { lastCompletedOn: '2026-12-06' }), '2026-12-09')).toBe(true)
    expect(skippable(task(bathroom, { lastCompletedOn: '2026-12-01' }), '2026-12-09')).toBe(true)
    expect(skippable(task(bathroom, { lastCompletedOn: '2026-12-07' }), '2026-12-09')).toBe(false)
  })

  it('una de cada N días con el día elegido para la próxima vez (US-41): desde ese día', () => {
    const postponed: Frequency = { kind: 'interval', days: 3, nextDueOn: '2026-12-11' }
    expect(skippable(task(postponed, { lastCompletedOn: '2026-12-01' }), '2026-12-09')).toBe(false)
    expect(skippable(task(postponed, { lastCompletedOn: '2026-12-01' }), '2026-12-11')).toBe(true)
    const advanced: Frequency = { kind: 'interval', days: 3, nextDueOn: '2026-12-08' }
    expect(skippable(task(advanced, { lastCompletedOn: '2026-12-07' }), '2026-12-09')).toBe(true)
  })

  it('no una que ya tiene vuelta hoy (hecha o saltada, con cualquier frecuencia)', () => {
    expect(skippable(task(bathroom, { lastCompletedOn: '2026-12-01', lastRoundOn: '2026-12-09' }), '2026-12-09')).toBe(false)
  })

  it('una puntual nunca: se cancela', () => {
    expect(skippable(task(oneOff), '2026-12-09')).toBe(false)
    expect(skippable(task({ kind: 'oneOff', dueOn: '2026-12-01' }), '2026-12-09')).toBe(false)
  })
})

describe('nextDueAfterSkip: cuándo vuelve a tocar, para la confirmación', () => {
  it('una semanal, el finde siguiente; una de cada 15 días, dos findes después', () => {
    expect(nextDueAfterSkip(task(weekly), '2026-12-05')).toEqual({ kind: 'weekend', saturday: '2026-12-12' })
    expect(nextDueAfterSkip(task(weekly), '2026-12-11')).toEqual({ kind: 'weekend', saturday: '2026-12-12' })
    expect(nextDueAfterSkip(task(biweekly), '2026-12-05')).toEqual({ kind: 'weekend', saturday: '2026-12-19' })
  })

  it('una de cada N días, N días después de hoy, aunque tuviera un día elegido', () => {
    expect(nextDueAfterSkip(task(bathroom, { lastCompletedOn: '2026-12-01' }), '2026-12-09')).toEqual({
      kind: 'date',
      day: '2026-12-12',
    })
    const advanced: Frequency = { kind: 'interval', days: 3, nextDueOn: '2026-12-08' }
    expect(nextDueAfterSkip(task(advanced), '2026-12-09')).toEqual({ kind: 'date', day: '2026-12-12' })
  })

  it('entre meses y años', () => {
    expect(nextDueAfterSkip(task(bathroom), '2026-12-30')).toEqual({ kind: 'date', day: '2027-01-02' })
    expect(nextDueAfterSkip(task(weekly), '2027-02-27')).toEqual({ kind: 'weekend', saturday: '2027-03-06' })
  })

  it('con el cambio de hora (domingo 29 de marzo y 25 de octubre de 2026)', () => {
    const since = { createdOn: '2026-01-01', frequencySince: '2026-01-01' }
    expect(nextDueAfterSkip(task(weekly, since), '2026-03-29')).toEqual({ kind: 'weekend', saturday: '2026-04-04' })
    expect(nextDueAfterSkip(task(weekly), '2026-10-25')).toEqual({ kind: 'weekend', saturday: '2026-10-31' })
    expect(nextDueAfterSkip(task(bathroom, since), '2026-03-28')).toEqual({ kind: 'date', day: '2026-03-31' })
    expect(nextDueAfterSkip(task(bathroom), '2026-10-24')).toEqual({ kind: 'date', day: '2026-10-27' })
  })

  it('en un año bisiesto, con el 29 de febrero', () => {
    expect(nextDueAfterSkip(task(bathroom), '2028-02-27')).toEqual({ kind: 'date', day: '2028-03-01' })
    expect(nextDueAfterSkip(task(bathroom), '2027-02-27')).toEqual({ kind: 'date', day: '2027-03-02' })
    expect(nextDueAfterSkip(task(weekly), '2028-02-26')).toEqual({ kind: 'weekend', saturday: '2028-03-04' })
    expect(skippable(task(weekly, { lastCompletedOn: '2028-02-20' }), '2028-02-29')).toBe(true)
  })
})
