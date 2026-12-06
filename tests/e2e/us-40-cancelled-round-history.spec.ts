import { expect, test, type Locator, type Page } from '@playwright/test'
import { addDays, dayOfWeek, daysBetween } from '../../src/domain/dates'
import { describeHistoryDay, describeWeekendDays } from '../../src/domain/history'
import { historyMenu, openTaskActions, openTaskParts, signIn, task, todayInMadrid } from './helpers/app'
import { addPastPartCompletions, cancelTask, setAllTasksCreatedOn } from './helpers/database'
import { uniqueEmail } from './helpers/mailbox'

// US-40 · Ver en el histórico las tareas canceladas (#58)
//
// Necesitan Supabase en local (npx supabase start): usan su buzón de pruebas.
// Qué vuelta se cierra al cancelar, con cada frecuencia (y cuándo no hay ninguna), se prueba en
// tests/unit/domain/history.test.ts.

/** El sábado de la vuelta de fin de semana anterior a la de hoy, y el viernes en que acabó. */
function previousWeekend() {
  const today = todayInMadrid()
  const saturday = addDays(today, -((dayOfWeek(today) + 1) % 7) - 7)
  return { saturday, friday: addDays(saturday, 6) }
}

/** Las entradas del histórico de un día. */
function historyDay(page: Page, day: string) {
  return page.getByRole('region', { name: describeHistoryDay(day, todayInMadrid(), 'es'), exact: true })
}

function cancelledEntry(page: Page, day: string, taskName: string) {
  return historyDay(page, day)
    .getByRole('listitem')
    .filter({ has: page.getByText(taskName, { exact: true }) })
    .filter({ hasText: 'Cancelada' })
}

/** Las partes del detalle de una vuelta, en su orden. */
function detailParts(entry: Locator) {
  return entry.getByRole('list', { name: 'Partes' }).getByRole('listitem')
}

async function openHistory(page: Page) {
  await page.getByRole('button', { name: 'Histórico' }).click()
  await expect(page.getByRole('heading', { level: 2, name: 'Histórico' })).toBeVisible()
}

/** Entra con las tareas por defecto creadas hace un mes: así ya tienen vueltas pasadas. */
async function signInWithOldTasks(page: Page) {
  const email = uniqueEmail()
  await signIn(page, email)
  await setAllTasksCreatedOn(email, addDays(todayInMadrid(), -30))
  await page.reload()
  await expect(task(page, 'Superficies')).toBeVisible()
  return email
}

test.describe('US-40 · Ver en el histórico las tareas canceladas', () => {
  test('al cancelar una tarea, su vuelta en curso se cierra como «Cancelada», con su % y sus partes', async ({ page }) => {
    await signInWithOldTasks(page)
    // La vuelta de ahora de Superficies, con la cocina hecha; después, se cancela.
    const surfaces = task(page, 'Superficies')
    await openTaskParts(surfaces)
    await surfaces.getByRole('button', { name: 'Marcar Cocina como hecha' }).click()
    await expect(surfaces).toContainText('Llevas 50 %')
    await openTaskActions(surfaces)
    await page.getByRole('button', { name: 'Cancelar tarea: Superficies' }).click()
    await page.getByRole('form', { name: 'Cancelar Superficies' }).getByRole('button', { name: 'Cancelar tarea' }).click()
    await expect(task(page, 'Superficies')).toHaveCount(0)
    await openHistory(page)

    const today = todayInMadrid()
    const saturday = addDays(today, -((dayOfWeek(today) + 1) % 7))
    const entry = cancelledEntry(page, today, 'Superficies')
    await expect(entry).toContainText('Cancelada')
    await entry.getByRole('button', { name: 'Detalle de Superficies · 50 %' }).click()
    await expect(entry.getByRole('definition')).toHaveText([describeWeekendDays(saturday, 'es')])
    await expect(detailParts(entry)).toHaveText([
      /^Cocina 50 %\s*Hecha el .+$/,
      /^Salón 25 %\s*Sin hacer$/,
      /^Dormitorio 25 %\s*Sin hacer$/,
    ])
  })

  test('las vueltas anteriores siguen con su estado, y la que se cerró ya no sale como «Parcial»', async ({ page }) => {
    const email = await signInWithOldTasks(page)
    // Los dos findes anteriores, la cocina; y se canceló el domingo del finde pasado.
    const { saturday, friday } = previousWeekend()
    await addPastPartCompletions(email, 'Superficies', ['Cocina'], 2)
    await cancelTask(email, 'Superficies', daysBetween(addDays(saturday, 1), todayInMadrid()))
    await page.reload()
    await openHistory(page)

    // La vuelta del finde pasado: «Cancelada» el domingo, con su 50 %; no «Parcial» el viernes.
    const cancelled = cancelledEntry(page, addDays(saturday, 1), 'Superficies')
    await expect(cancelled.getByRole('button', { name: 'Detalle de Superficies · 50 %' })).toBeVisible()
    await expect(historyDay(page, friday).getByRole('listitem').filter({ hasText: 'Superficies' })).toHaveCount(0)
    // La de antes, «Parcial», como siempre; y las de antes de esa, «No completada».
    const earlier = historyDay(page, addDays(friday, -7)).getByRole('listitem').filter({ hasText: 'Superficies' })
    await expect(earlier).toContainText('Parcial')
    await expect(historyDay(page, addDays(friday, -14)).getByRole('listitem').filter({ hasText: 'Superficies' })).toContainText(
      'No completada',
    )
  })

  test('en el histórico se ve que la tarea está cancelada, y se puede reactivar', async ({ page }) => {
    const email = await signInWithOldTasks(page)
    await cancelTask(email, 'Baño')
    await page.reload()
    await openHistory(page)

    const entry = cancelledEntry(page, todayInMadrid(), 'Baño')
    await expect(entry).toContainText('Cancelada')
    await expect(historyMenu(page, 'Baño')).toBeVisible()
  })
})
