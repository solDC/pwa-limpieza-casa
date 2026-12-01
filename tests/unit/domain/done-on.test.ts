import { describe, expect, it } from 'vitest'
import { canMarkEarlier, defaultDoneOn, doneOnError, earliestDoneOn } from '../../../src/domain/done-on'
import type { Round } from '../../../src/domain/frequency'
import type { Frequency, Task } from '../../../src/domain/task'

// US-46 · Marcar como hecha en un día anterior (#65): qué días se pueden elegir.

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
const biweekly: Frequency = { kind: 'weekendBiweekly', startOn: '2026-11-14' }
const bathroom: Frequency = { kind: 'interval', days: 3, nextDueOn: null }
const oneOff: Frequency = { kind: 'oneOff', dueOn: null }
const weekend: Round = { startsOn: '2026-11-28', dueBy: '2026-12-04' }

describe('earliestDoneOn: el primer día que se puede elegir', () => {
  it('en una de fin de semana, el sábado de su vuelta', () => {
    expect(earliestDoneOn(task(weekly, { lastCompletedOn: '2026-11-22' }), weekend)).toBe('2026-11-28')
    expect(earliestDoneOn(task(biweekly), weekend)).toBe('2026-11-28')
  })

  it('en una de fin de semana, tampoco el mismo día que la última vez que se hizo', () => {
    expect(earliestDoneOn(task(weekly, { lastCompletedOn: '2026-11-28' }), weekend)).toBe('2026-11-29')
  })

  it('en una de cada N días, el día siguiente a la última vez', () => {
    expect(earliestDoneOn(task(bathroom, { lastCompletedOn: '2026-11-25' }), { startsOn: '2026-11-28', dueBy: null })).toBe(
      '2026-11-26',
    )
  })

  it('al pasar de mes y de año, el día siguiente es el 1', () => {
    expect(earliestDoneOn(task(bathroom, { lastCompletedOn: '2026-11-30' }), { startsOn: '2026-12-03', dueBy: null })).toBe(
      '2026-12-01',
    )
    expect(earliestDoneOn(task(bathroom, { lastCompletedOn: '2026-12-31' }), { startsOn: '2027-01-03', dueBy: null })).toBe(
      '2027-01-01',
    )
  })

  it('en un año bisiesto, el 29 de febrero', () => {
    expect(earliestDoneOn(task(bathroom, { lastCompletedOn: '2028-02-28' }), { startsOn: '2028-03-02', dueBy: null })).toBe(
      '2028-02-29',
    )
  })

  it('si nunca se ha hecho, el día desde el que cuenta su frecuencia', () => {
    expect(earliestDoneOn(task(bathroom, { frequencySince: '2026-11-20' }), { startsOn: '2026-11-20', dueBy: null })).toBe(
      '2026-11-20',
    )
    expect(earliestDoneOn(task(oneOff, { frequencySince: '2026-11-15' }), { startsOn: null, dueBy: null })).toBe('2026-11-15')
  })

  it('nunca antes de que se cambiara la frecuencia, aunque la última vez sea anterior', () => {
    const changed = task(bathroom, { lastCompletedOn: '2026-11-10', frequencySince: '2026-11-24' })
    expect(earliestDoneOn(changed, { startsOn: '2026-11-24', dueBy: null })).toBe('2026-11-24')
  })

  it('en una puntual hecha antes con otra frecuencia, desde el día siguiente a esa vez (US-53)', () => {
    const changed = task(oneOff, { frequencySince: '2026-11-28', lastRoundOn: '2026-11-28' })
    expect(earliestDoneOn(changed, { startsOn: null, dueBy: null })).toBe('2026-11-29')
  })

  it('con partes hechas en la vuelta, desde el último día en que se hizo una', () => {
    const halfDone = task(weekly, {
      partCompletions: [
        { partId: 'kitchen', startsOn: '2026-11-28', completedOn: '2026-11-29' },
        // De la vuelta anterior: no cuenta.
        { partId: 'living', startsOn: '2026-11-21', completedOn: '2026-11-27' },
      ],
    })
    expect(earliestDoneOn(halfDone, weekend)).toBe('2026-11-29')
  })
})

describe('canMarkEarlier: si sale «Marcar en otro día»', () => {
  it('sí, si hay algún día anterior a hoy que valga', () => {
    expect(canMarkEarlier(task(weekly), weekend, '2026-11-30')).toBe(true)
    expect(canMarkEarlier(task(bathroom, { lastCompletedOn: '2026-11-25' }), { startsOn: '2026-11-28', dueBy: null }, '2026-11-30')).toBe(
      true,
    )
  })

  it('no el sábado de una de fin de semana: el único día que vale es hoy', () => {
    expect(canMarkEarlier(task(weekly), weekend, '2026-11-28')).toBe(false)
  })

  it('no si se hizo ayer la última vez, ni si ya se ha hecho hoy', () => {
    const round: Round = { startsOn: '2026-12-02', dueBy: null }
    expect(canMarkEarlier(task(bathroom, { lastCompletedOn: '2026-11-29' }), round, '2026-11-30')).toBe(false)
    expect(canMarkEarlier(task(bathroom, { lastCompletedOn: '2026-11-30' }), round, '2026-11-30')).toBe(false)
  })

  it('no en una tarea creada hoy', () => {
    expect(canMarkEarlier(task(oneOff, { frequencySince: '2026-11-30' }), { startsOn: null, dueBy: null }, '2026-11-30')).toBe(false)
  })

  it('no si ya se ha hecho una parte hoy', () => {
    const partToday = task(weekly, { partCompletions: [{ partId: 'kitchen', startsOn: '2026-11-28', completedOn: '2026-11-30' }] })
    expect(canMarkEarlier(partToday, weekend, '2026-11-30')).toBe(false)
  })

  it('no en la vuelta de un finde que aún no ha empezado', () => {
    expect(canMarkEarlier(task(weekly), { startsOn: '2026-12-05', dueBy: '2026-12-11' }, '2026-12-03')).toBe(false)
  })
})

describe('defaultDoneOn y doneOnError', () => {
  it('sale elegido ayer, también el día 1 del mes', () => {
    expect(defaultDoneOn('2026-11-30')).toBe('2026-11-29')
    expect(defaultDoneOn('2026-12-01')).toBe('2026-11-30')
    expect(defaultDoneOn('2028-03-01')).toBe('2028-02-29')
  })

  it('vale cualquier día del primero que vale a hoy', () => {
    expect(doneOnError('2026-11-28', '2026-11-28', '2026-11-30', 'es')).toBeUndefined()
    expect(doneOnError('2026-11-30', '2026-11-28', '2026-11-30', 'es')).toBeUndefined()
  })

  it('un día anterior, uno futuro o ninguno no valen: dice entre qué días', () => {
    expect(doneOnError('2026-11-27', '2026-11-28', '2026-11-30', 'es')).toBe('Elige un día del sáb 28 nov a hoy.')
    expect(doneOnError('2026-12-01', '2026-11-28', '2026-11-30', 'es')).toBe('Elige un día del sáb 28 nov a hoy.')
    expect(doneOnError('', '2026-11-28', '2026-11-30', 'en')).toBe('Choose a day from Sat 28 Nov to today.')
  })
})
