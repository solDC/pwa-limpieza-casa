import { expect, type Page } from '@playwright/test'
import { addDays, dayOfWeek } from '../../../src/domain/dates'
import type { LocalDate } from '../../../src/domain/task'
import { describeHistoryDay } from '../../../src/domain/history-text'
import { todayInMadrid } from './app'

// Pasos comunes de las pruebas e2e del histórico (US-31 y las que lo usan), en castellano.

/** Abre la pestaña «Histórico» y espera a su título. */
export async function openHistory(page: Page) {
  await page.getByRole('button', { name: 'Histórico' }).click()
  await expect(page.getByRole('heading', { level: 2, name: 'Histórico' })).toBeVisible()
}

/** Un día del histórico («Hoy», «Ayer», «Vie 4 dic»…), por su fecha. */
export function historyDay(page: Page, day: LocalDate) {
  return page.getByRole('region', { name: describeHistoryDay(day, todayInMadrid(), 'es'), exact: true })
}

/** La entrada de una tarea en un día del histórico, por el nombre exacto de la tarea. */
export function historyEntry(page: Page, day: LocalDate, taskName: string) {
  return historyDay(page, day)
    .getByRole('listitem')
    .filter({ has: page.getByText(taskName, { exact: true }) })
}

/** El fin de semana anterior al de esta semana: su sábado y el viernes siguiente, el último día de su vuelta. */
export function previousWeekend() {
  const today = todayInMadrid()
  const saturday = addDays(today, -((dayOfWeek(today) + 1) % 7) - 7)
  return { saturday, friday: addDays(saturday, 6) }
}
