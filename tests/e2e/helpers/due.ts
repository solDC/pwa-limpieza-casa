import { addDays, daysBetween, formatDayMonth, formatShortDate } from '../../../src/domain/dates'
import type { Language } from '../../../src/domain/language'
import { todayInMadrid } from './app'

// US-64 · El texto de la etiqueta de cuándo toca, para comprobarlo en las tarjetas. Las palabras
// se escriben aquí, no con dueBadge(), para que la prueba compruebe lo que dice la historia.

const WORDS = {
  es: { tomorrow: 'Mañana', inDays: 'En {n} días', weekendOf: 'Finde del', thisWeekend: 'Toca este finde' },
  en: { tomorrow: 'Tomorrow', inDays: 'In {n} days', weekendOf: 'Weekend of', thisWeekend: 'Due this weekend' },
}

function capitalize(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1)
}

function left(date: string, today: string, language: Language): string {
  const days = daysBetween(today, date)
  return days === 1 ? WORDS[language].tomorrow : WORDS[language].inDays.replace('{n}', String(days))
}

/** «Mié 25 nov · En 3 días» o «Jue 26 nov · Mañana»: una de cada N días o puntual, más adelante. */
export function dueOn(date: string, today = todayInMadrid(), language: Language = 'es'): string {
  return `${capitalize(formatShortDate(date, language))} · ${left(date, today, language)}`
}

/**
 * Una de fin de semana sin retraso: «Toca este finde» el sábado y el domingo de su finde y, antes,
 * «Finde del 12 dic · En 6 días» (lo que falta hasta el sábado).
 */
export function dueWeekend(saturday: string, today = todayInMadrid(), language: Language = 'es'): string {
  if (today === saturday || today === addDays(saturday, 1)) return WORDS[language].thisWeekend
  return `${WORDS[language].weekendOf} ${formatDayMonth(saturday, language)} · ${left(saturday, today, language)}`
}
