import { describe, expect, it } from 'vitest'
import { describeHistoryDay, describeOutcome, describeRoundDue, describeWeekendDays } from '../../../src/domain/history-text'

// US-31 · Los textos del histórico; US-58 · para cuándo era cada vuelta.
// Noviembre de 2026: el lunes 23.

const today = '2026-11-23'

describe('textos del histórico', () => {
  it('el día: «Hoy», «Ayer» o la fecha larga', () => {
    expect(describeHistoryDay('2026-11-23', today, 'es')).toBe('Hoy')
    expect(describeHistoryDay('2026-11-22', today, 'es')).toBe('Ayer')
    expect(describeHistoryDay('2026-11-21', today, 'es')).toBe('Sábado 21 de noviembre')
    expect(describeHistoryDay('2026-11-23', today, 'en')).toBe('Today')
    expect(describeHistoryDay('2026-11-22', today, 'en')).toBe('Yesterday')
    expect(describeHistoryDay('2026-11-21', today, 'en')).toBe('Saturday 21 November')
  })

  it('ayer, también a fin de mes y de año', () => {
    expect(describeHistoryDay('2026-11-30', '2026-12-01', 'es')).toBe('Ayer')
    expect(describeHistoryDay('2026-12-31', '2027-01-01', 'es')).toBe('Ayer')
  })

  it('el estado', () => {
    expect(describeOutcome({ status: 'completed' }, 'es')).toBe('Completada')
    expect(describeOutcome({ status: 'partial', percent: 60, weekend: '2026-11-14' }, 'es')).toBe('Parcial')
    expect(describeOutcome({ status: 'notCompleted', weekend: '2026-11-14' }, 'es')).toBe('No completada')
    expect(describeOutcome({ status: 'completed' }, 'en')).toBe('Completed')
    expect(describeOutcome({ status: 'partial', percent: 60, weekend: '2026-11-14' }, 'en')).toBe('Partial')
    expect(describeOutcome({ status: 'notCompleted', weekend: '2026-11-14' }, 'en')).toBe('Not completed')
  })

  it('el finde, también entre dos meses', () => {
    expect(describeWeekendDays('2026-11-14', 'es')).toBe('Finde del 14-15 nov')
    expect(describeWeekendDays('2026-10-31', 'es')).toBe('Finde del 31 oct-1 nov')
    expect(describeWeekendDays('2026-11-14', 'en')).toBe('Weekend of 14-15 Nov')
    expect(describeWeekendDays('2027-01-30', 'en')).toBe('Weekend of 30-31 Jan')
  })

  it('para cuándo era, en los dos idiomas', () => {
    expect(describeRoundDue({ kind: 'weekend', saturday: '2026-11-14' }, 'es')).toBe('Finde del 14-15 nov')
    expect(describeRoundDue({ kind: 'date', day: '2026-12-03' }, 'es')).toBe('jue 3 dic')
    expect(describeRoundDue({ kind: 'date', day: '2026-12-03' }, 'en')).toBe('Thu 3 Dec')
    expect(describeRoundDue({ kind: 'none' }, 'es')).toBe('Sin fecha')
    expect(describeRoundDue({ kind: 'none' }, 'en')).toBe('No date')
  })
})
