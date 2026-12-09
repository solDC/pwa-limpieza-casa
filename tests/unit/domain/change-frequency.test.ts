import { describe, expect, it } from 'vitest'
import {
  changeFrequencyWeekends,
  frequencyDraftOf,
  validateFrequencyChange,
  weekendCarryStart,
  withFrequencyChanged,
  type FrequencyCarry,
  type FrequencyChangeSaved,
} from '../../../src/domain/change-frequency'
import { currentRound } from '../../../src/domain/frequency'
import { roundProgress } from '../../../src/domain/progress'
import type { Frequency, Task } from '../../../src/domain/task'

// US-53 · Cambiar cada cuánto toca una tarea (#93).
// Noviembre de 2026: el sábado 21, el domingo 22, el lunes 23.

const task = (frequency: Frequency, changes: Partial<Task> = {}): Task => ({
  id: 'task',
  householdId: 'home',
  name: 'Baño',
  defaultKey: null,
  frequency,
  parts: [],
  createdOn: '2026-11-01',
  frequencySince: '2026-11-01',
  cancelledOn: null,
  lastCompletedOn: null,
  partCompletions: [],
  ...changes,
})

const weekly: Frequency = { kind: 'weekendWeekly', startOn: null }
const every3: Frequency = { kind: 'interval', days: 3, nextDueOn: null }
const today = '2026-11-23'

describe('el formulario empieza con la frecuencia que tiene', () => {
  it('cada una con lo suyo', () => {
    expect(frequencyDraftOf(task(every3))).toMatchObject({ frequencyKind: 'interval', intervalDays: '3' })
    expect(frequencyDraftOf(task(weekly))).toMatchObject({ frequencyKind: 'weekendWeekly', intervalDays: '' })
    expect(
      frequencyDraftOf(task({ kind: 'weekendBiweekly', startOn: '2026-11-07' })),
    ).toMatchObject({ frequencyKind: 'weekendBiweekly', biweeklyStartOn: null })
    expect(frequencyDraftOf(task({ kind: 'oneOff', dueOn: '2026-12-01' }))).toMatchObject({
      frequencyKind: 'oneOff',
      dueOn: null,
    })
  })
})

describe('qué se guarda', () => {
  it('otra frecuencia, con lo que pide', () => {
    const draft = { ...frequencyDraftOf(task(every3)), frequencyKind: 'weekendWeekly' as const }
    expect(validateFrequencyChange(task(every3), draft, 'es', today)).toEqual({
      status: 'valid',
      frequency: { kind: 'weekendWeekly', startOn: null },
    })
  })

  it('solo el número de días', () => {
    const draft = { ...frequencyDraftOf(task(every3)), intervalDays: '5' }
    expect(validateFrequencyChange(task(every3), draft, 'es', today)).toEqual({
      status: 'valid',
      frequency: { kind: 'interval', days: 5, nextDueOn: null },
    })
  })

  it('a cada N días, sin fecha: la pone la base de datos', () => {
    const draft = { ...frequencyDraftOf(task(weekly)), frequencyKind: 'interval' as const, intervalDays: '7' }
    expect(validateFrequencyChange(task(weekly), draft, 'es', today)).toEqual({
      status: 'valid',
      frequency: { kind: 'interval', days: 7, nextDueOn: null },
    })
  })

  it('a puntual, con fecha opcional (hoy o un día futuro)', () => {
    const draft = { ...frequencyDraftOf(task(weekly)), frequencyKind: 'oneOff' as const, dueOn: '2026-11-22' }
    expect(validateFrequencyChange(task(weekly), draft, 'es', today)).toEqual({
      status: 'invalid',
      errors: { dueOn: 'Elige hoy o un día futuro.' },
    })
  })

  it('si falta lo que pide, lo dice, en el idioma elegido', () => {
    const draft = { ...frequencyDraftOf(task(weekly)), frequencyKind: 'interval' as const, intervalDays: '0' }
    expect(validateFrequencyChange(task(weekly), draft, 'en', today)).toEqual({
      status: 'invalid',
      errors: { intervalDays: 'Enter how many days: from 1 to 365.' },
    })
  })

  it('si no cambia nada, no hay nada que guardar', () => {
    for (const frequency of [weekly, every3, { kind: 'oneOff', dueOn: null } as Frequency]) {
      expect(validateFrequencyChange(task(frequency), frequencyDraftOf(task(frequency)), 'es', today)).toEqual({
        status: 'unchanged',
      })
    }
    const biweekly = task({ kind: 'weekendBiweekly', startOn: '2026-11-07' })
    expect(validateFrequencyChange(biweekly, frequencyDraftOf(biweekly), 'es', today)).toEqual({ status: 'unchanged' })
    // Los días, aunque se escriban de otra forma.
    expect(validateFrequencyChange(task(every3), { ...frequencyDraftOf(task(every3)), intervalDays: ' 3 ' }, 'es', today))
      .toEqual({ status: 'unchanged' })
  })

  it('no vuelve a puntual si se le quedaron partes hechas como puntual: lo dice, en el idioma elegido', () => {
    const leftover = task(weekly, {
      parts: [{ id: 'a', name: 'A', defaultKey: null, weight: 100 }],
      partCompletions: [{ partId: 'a', startsOn: null, completedOn: '2026-11-10' }],
    })
    const draft = { ...frequencyDraftOf(leftover), frequencyKind: 'oneOff' as const }
    expect(validateFrequencyChange(leftover, draft, 'es', today)).toEqual({
      status: 'invalid',
      errors: { frequency: 'No puede volver a ser puntual: ya tiene partes hechas como puntual.' },
    })
    expect(validateFrequencyChange(leftover, draft, 'en', today)).toEqual({
      status: 'invalid',
      errors: { frequency: 'It can’t be a one-off again: it already has parts done as a one-off.' },
    })
    // A otra frecuencia, sí.
    const toInterval = { ...draft, frequencyKind: 'interval' as const, intervalDays: '7' }
    expect(validateFrequencyChange(leftover, toInterval, 'es', today)).toMatchObject({ status: 'valid' })
  })

  it('una de cada 15 días con otro primer finde sí es un cambio (otro calendario)', () => {
    const biweekly = task({ kind: 'weekendBiweekly', startOn: '2026-11-07' })
    const draft = { ...frequencyDraftOf(biweekly), biweeklyStartOn: '2026-11-28' }
    expect(validateFrequencyChange(biweekly, draft, 'es', today)).toEqual({
      status: 'valid',
      frequency: { kind: 'weekendBiweekly', startOn: '2026-11-28' },
    })
  })
})

const halfDoneParts = (completedOn: string, startsOn = '2026-11-21') => ({
  parts: [
    { id: 'a', name: 'A', defaultKey: null, weight: 50 },
    { id: 'b', name: 'B', defaultKey: null, weight: 50 },
  ],
  partCompletions: [{ partId: 'a', startsOn, completedOn }],
})

describe('a qué vuelta de fin de semana pasan las partes hechas de la vuelta a medias', () => {
  it('a la de este finde (de sábado a viernes), si se hicieron desde su sábado, aunque hoy sea entre semana', () => {
    const halfDone = task(weekly, halfDoneParts('2026-11-21'))
    for (const day of ['2026-11-21', '2026-11-22', '2026-11-23', '2026-11-27']) {
      expect(weekendCarryStart(halfDone, currentRound(halfDone, day), day)).toBe('2026-11-21')
    }
  })

  it('a ninguna si se hicieron antes de este finde, si este finde ya se hizo o si la tarea no existía ese finde', () => {
    // De una de cada N días, hecha el viernes 20 (antes del sábado 21).
    const before = task(every3, { ...halfDoneParts('2026-11-20', '2026-11-19') })
    expect(weekendCarryStart(before, currentRound(before, today), today)).toBeNull()
    // De una de cada N días hecha entera el sábado 21, con una parte de la siguiente el 22.
    const doneThisWeek = task(every3, { lastCompletedOn: '2026-11-21', ...halfDoneParts('2026-11-22', '2026-11-24') })
    expect(weekendCarryStart(doneThisWeek, currentRound(doneThisWeek, today), today)).toBeNull()
    // Creada el lunes 23 (su primer finde aún no ha llegado).
    const created = task(every3, { createdOn: '2026-11-23', frequencySince: '2026-11-23', ...halfDoneParts('2026-11-23', '2026-11-23') })
    expect(weekendCarryStart(created, currentRound(created, today), today)).toBeNull()
    // Sin partes hechas.
    expect(weekendCarryStart(task(weekly), currentRound(task(weekly), today), today)).toBeNull()
    // La cocina ya está hecha en la vuelta de este finde (de un cambio anterior): chocaría.
    const leftover = task(every3, {
      lastCompletedOn: '2026-11-20',
      ...halfDoneParts('2026-11-23', '2026-11-23'),
    })
    leftover.partCompletions.push({ partId: 'a', startsOn: '2026-11-21', completedOn: '2026-11-21' })
    expect(weekendCarryStart(leftover, currentRound(leftover, today), today)).toBeNull()
  })
})

describe('fechas límite: cambio de hora y años bisiestos', () => {
  const since = { createdOn: '2026-01-01', frequencySince: '2026-01-01' }

  it('las partes de este finde pasan a su vuelta también con el cambio de hora (domingo 29 de marzo y 25 de octubre)', () => {
    for (const [saturday, days] of [
      ['2026-03-28', ['2026-03-28', '2026-03-29', '2026-03-30', '2026-04-03']],
      ['2026-10-24', ['2026-10-24', '2026-10-25', '2026-10-26', '2026-10-30']],
    ] as const) {
      const halfDone = task(weekly, { ...since, ...halfDoneParts(saturday, saturday) })
      for (const day of days) expect(weekendCarryStart(halfDone, currentRound(halfDone, day), day)).toBe(saturday)
    }
  })

  it('los findes que se ofrecen, después del cambio de hora y con el 29 de febrero', () => {
    const afterDst = task(every3, since)
    expect(changeFrequencyWeekends(afterDst, currentRound(afterDst, '2026-10-26')!, '2026-10-26')).toEqual([
      '2026-10-31',
      '2026-11-07',
    ])
    const leap = task(every3, { createdOn: '2028-01-01', frequencySince: '2028-01-01' })
    expect(changeFrequencyWeekends(leap, currentRound(leap, '2028-02-28')!, '2028-02-28')).toEqual([
      '2028-03-04',
      '2028-03-11',
    ])
  })
})

describe('los findes que se ofrecen para empezar una de cada 15 días', () => {
  it('los dos próximos, como al crearla', () => {
    const round = currentRound(task(every3), today)!
    expect(changeFrequencyWeekends(task(every3), round, today)).toEqual(['2026-11-28', '2026-12-05'])
  })

  it('con la vuelta de este finde a medias, este finde (aunque hoy sea entre semana) y el siguiente', () => {
    const halfDone = task(weekly, halfDoneParts('2026-11-21'))
    expect(changeFrequencyWeekends(halfDone, currentRound(halfDone, today)!, today)).toEqual(['2026-11-21', '2026-11-28'])
    const untouched = task(weekly)
    expect(changeFrequencyWeekends(untouched, currentRound(untouched, '2026-11-22')!, '2026-11-22')).toEqual([
      '2026-11-21',
      '2026-11-28',
    ])
  })

  it('si la vuelta a medias no puede pasar a este finde, desde el siguiente al suyo', () => {
    // Una de cada N días con la vuelta del sábado 21 a medias desde el viernes 20.
    const halfDone = task(every3, { lastCompletedOn: '2026-11-18', ...halfDoneParts('2026-11-20') })
    expect(changeFrequencyWeekends(halfDone, currentRound(halfDone, '2026-11-22')!, '2026-11-22')).toEqual([
      '2026-11-28',
      '2026-12-05',
    ])
  })
})

/** Lo que devuelve la base de datos al cambiar la frecuencia. */
const saved = (
  frequencySince: string,
  nextDueOn: string | null = null,
  carried: FrequencyCarry | null = null,
  lastCompletedOn: string | null = null,
): FrequencyChangeSaved => ({ frequencySince, nextDueOn, carried, lastCompletedOn })

describe('la tarea, ya cambiada', () => {
  it('con la frecuencia nueva, desde el día que dice la base de datos', () => {
    const changed = withFrequencyChanged(task(weekly), { kind: 'interval', days: 7, nextDueOn: null }, saved(today, '2026-11-23'))
    expect(changed.frequency).toEqual({ kind: 'interval', days: 7, nextDueOn: '2026-11-23' })
    expect(changed.frequencySince).toBe(today)
  })

  it('una de cada N días nunca hecha toca desde el día del cambio, sin retraso', () => {
    const changed = withFrequencyChanged(task(weekly), { kind: 'interval', days: 7, nextDueOn: null }, saved(today))
    expect(currentRound(changed, today)).toEqual({ startsOn: today, dueBy: null })
  })

  it('una de fin de semana cambiada entre semana empieza el finde siguiente, sin retraso', () => {
    const changed = withFrequencyChanged(task(every3), weekly, saved(today))
    expect(currentRound(changed, today)).toEqual({ startsOn: '2026-11-28', dueBy: '2026-12-04' })
  })

  it('con la vuelta a medias, sus partes hechas pasan a la vuelta nueva (como dice la base de datos)', () => {
    // Semanal; el sábado 21, la cocina; el domingo 22 pasa a cada 7 días: la vuelta nueva
    // empieza el 22 y se queda con la cocina.
    const halfDone = task(weekly, {
      parts: [
        { id: 'a', name: 'A', defaultKey: null, weight: 75 },
        { id: 'b', name: 'B', defaultKey: null, weight: 25 },
      ],
      partCompletions: [{ partId: 'a', startsOn: '2026-11-21', completedOn: '2026-11-21' }],
    })
    const changed = withFrequencyChanged(
      halfDone,
      { kind: 'interval', days: 7, nextDueOn: null },
      saved('2026-11-22', null, { from: '2026-11-21', to: '2026-11-22' }),
    )
    const round = currentRound(changed, '2026-11-22')!
    expect(round).toEqual({ startsOn: '2026-11-22', dueBy: null })
    expect(roundProgress(changed, round).percent).toBe(75)
    // A puntual, a su vuelta sin fecha.
    const oneOff = withFrequencyChanged(
      halfDone,
      { kind: 'oneOff', dueOn: null },
      saved('2026-11-22', null, { from: '2026-11-21', to: null }),
    )
    expect(roundProgress(oneOff, currentRound(oneOff, '2026-11-22')!).percent).toBe(75)
  })

  it('si no pasan, se quedan en la vuelta de antes, y la nueva empieza sin ellas', () => {
    const halfDone = task(every3, {
      lastCompletedOn: '2026-11-10',
      parts: [
        { id: 'a', name: 'A', defaultKey: null, weight: 50 },
        { id: 'b', name: 'B', defaultKey: null, weight: 50 },
      ],
      partCompletions: [{ partId: 'a', startsOn: '2026-11-13', completedOn: '2026-11-14' }],
    })
    const changed = withFrequencyChanged(halfDone, weekly, saved(today, null, null, '2026-11-10'))
    expect(roundProgress(changed, currentRound(changed, today)!).percent).toBe(0)
  })

  it('de puntual a otra frecuencia, con la última vez que dice la base de datos (la app no la tenía)', () => {
    // Semanal hecha el domingo 22, pasada a puntual (sin «última vez») y, el martes 24, a cada 10 días.
    const oneOff = task({ kind: 'oneOff', dueOn: null }, { lastCompletedOn: null })
    const changed = withFrequencyChanged(oneOff, { kind: 'interval', days: 10, nextDueOn: null }, saved('2026-11-24', null, null, '2026-11-22'))
    expect(currentRound(changed, '2026-11-24')).toEqual({ startsOn: '2026-12-02', dueBy: null })
  })

  it('una puntual hecha con la frecuencia de antes no cuenta como hecha', () => {
    // También si se hizo hoy, el mismo día del cambio.
    const done = task(every3, { lastCompletedOn: today })
    const changed = withFrequencyChanged(done, { kind: 'oneOff', dueOn: null }, saved(today, null, null, today))
    expect(currentRound(changed, today)).toEqual({ startsOn: null, dueBy: null })
  })
})
