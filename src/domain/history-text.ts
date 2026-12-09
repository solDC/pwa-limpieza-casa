// US-31 · Los textos del histórico, en el idioma elegido: el día, el estado de cada vuelta, su
// finde y para cuándo era (US-58). TypeScript puro.

import { addDays, capitalize, formatDayMonth, formatLongDate, formatShortDate } from './dates'
import type { RoundDue } from './frequency'
import type { RoundOutcome } from './history'
import type { Language } from './language'
import type { LocalDate } from './task'

/** El título de un día: «Hoy», «Ayer» o «Sábado 21 de noviembre». */
export function describeHistoryDay(day: LocalDate, today: LocalDate, language: Language): string {
  const text = HISTORY_TEXTS[language]
  if (day === today) return text.today
  if (day === addDays(today, -1)) return text.yesterday
  return capitalize(formatLongDate(day, language))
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
