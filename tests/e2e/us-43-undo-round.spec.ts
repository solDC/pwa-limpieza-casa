import { expect, test, type Page } from '@playwright/test'
import { addDays, formatShortDate } from '../../src/domain/dates'
import { newTaskForm, openTaskParts, signIn, signInInEnglish, task, taskInEnglish, todayInMadrid } from './helpers/app'
import { addPastRound, makeIntervalWithPartDoneDaysAgo, setAllTasksCreatedOn } from './helpers/database'
import { uniqueEmail } from './helpers/mailbox'

// US-43 · Deshacer una tarea marcada como hecha (#62)
//
// Necesitan Supabase en local (npx supabase start): usan su buzón de pruebas.

function historyEntry(page: Page, day: string, taskName: string) {
  return page.getByRole('region', { name: day, exact: true }).getByRole('listitem').filter({ hasText: taskName })
}

async function openHistory(page: Page) {
  await page.getByRole('button', { name: 'Histórico' }).click()
  await expect(page.getByRole('heading', { name: 'Histórico' })).toBeVisible()
}

/** Entra con las tareas creadas hace un mes. */
async function signInWithOldTasks(page: Page) {
  const email = uniqueEmail()
  await signIn(page, email)
  await setAllTasksCreatedOn(email, addDays(todayInMadrid(), -30))
  await page.reload()
  await expect(task(page, 'Baño')).toBeVisible()
  return email
}

test.describe('US-43 · Deshacer una tarea marcada como hecha', () => {
  test('en el histórico, solo la última vuelta completada de cada tarea tiene «Deshacer»', async ({ page }) => {
    const email = await signInWithOldTasks(page)
    // Baño (cada 3 días), hecho hace 10 días y hoy.
    const tenDaysAgo = addDays(todayInMadrid(), -10)
    await addPastRound(email, 'Baño', { startsOn: tenDaysAgo, dueBy: null, completedOn: tenDaysAgo })
    await page.reload()
    await task(page, 'Baño').getByRole('button', { name: 'Marcar como hecha' }).click()
    await expect(task(page, 'Baño')).toContainText('Toca:')

    await openHistory(page)
    const today = historyEntry(page, 'Hoy', 'Baño')
    await expect(today).toContainText('Completada')
    await expect(today.getByRole('button', { name: 'Deshacer Baño' })).toHaveText('Deshacer')
    const before = page.getByRole('listitem').filter({ hasText: 'Baño' }).filter({ hasNotText: 'Deshacer' })
    await expect(before).toHaveCount(1)
    await expect(page.getByRole('button', { name: 'Deshacer Baño' })).toHaveCount(1)
  })

  test('al deshacer, la vuelta sale del histórico y en «Qué toca» la tarea vuelve a como estaba', async ({ page }) => {
    const email = await signInWithOldTasks(page)
    const tenDaysAgo = addDays(todayInMadrid(), -10)
    await addPastRound(email, 'Baño', { startsOn: tenDaysAgo, dueBy: null, completedOn: tenDaysAgo })
    await page.reload()
    // Antes de marcarla: hecha hace 10 días, cada 3 días, va con retraso.
    await expect(task(page, 'Baño')).toContainText('Retrasada')
    await task(page, 'Baño').getByRole('button', { name: 'Marcar como hecha' }).click()
    await expect(task(page, 'Baño')).toContainText(`Toca: ${formatShortDate(addDays(todayInMadrid(), 3), 'es')}`)

    await openHistory(page)
    await page.getByRole('button', { name: 'Deshacer Baño' }).click()
    await expect(historyEntry(page, 'Hoy', 'Baño')).toHaveCount(0)

    await page.getByRole('button', { name: 'Qué toca' }).click()
    await expect(task(page, 'Baño')).toContainText('Retrasada')
    await page.reload()
    await expect(task(page, 'Baño')).toContainText('Retrasada')
  })

  test('una puntual deshecha vuelve a aparecer en «Qué toca»', async ({ page }) => {
    await signIn(page, uniqueEmail())
    await task(page, 'Cepillar suelo').getByRole('button', { name: 'Marcar como hecha' }).click()
    await expect(task(page, 'Cepillar suelo')).toHaveCount(0)

    await openHistory(page)
    await page.getByRole('button', { name: 'Deshacer Cepillar suelo' }).click()
    await expect(historyEntry(page, 'Hoy', 'Cepillar suelo')).toHaveCount(0)
    await page.getByRole('button', { name: 'Qué toca' }).click()
    await expect(task(page, 'Cepillar suelo')).toContainText('Sin fecha')
  })

  test('en una tarea con partes, quedan sin hacer las partes marcadas el día en que se terminó', async ({ page }) => {
    await signInWithOldTasks(page)
    const surfaces = task(page, 'Superficies')
    await openTaskParts(surfaces)
    await surfaces.getByRole('button', { name: 'Marcar todo como hecho' }).click()
    await expect(surfaces).not.toContainText('Llevas')

    await openHistory(page)
    await page.getByRole('button', { name: 'Deshacer Superficies' }).click()
    await expect(historyEntry(page, 'Hoy', 'Superficies')).toHaveCount(0)
    await page.getByRole('button', { name: 'Qué toca' }).click()
    await expect(surfaces).toContainText('Llevas 0 %')
    await openTaskParts(surfaces)
    await expect(surfaces.getByRole('button', { name: 'Marcar Cocina como hecha' })).toBeVisible()
  })

  test('las partes marcadas en días anteriores siguen hechas', async ({ page }) => {
    const email = await signInWithOldTasks(page)
    // Superficies, de cada 7 días, con la cocina hecha hace dos días; hoy, el resto.
    await makeIntervalWithPartDoneDaysAgo(email, 'Superficies', 'Cocina', 2)
    await page.reload()
    const surfaces = task(page, 'Superficies')
    await expect(surfaces).toContainText('Llevas 50 %')
    await openTaskParts(surfaces)
    await surfaces.getByRole('button', { name: 'Marcar todo como hecho' }).click()
    await expect(surfaces).toContainText(`Toca: ${formatShortDate(addDays(todayInMadrid(), 7), 'es')}`)

    await openHistory(page)
    await page.getByRole('button', { name: 'Deshacer Superficies' }).click()
    await expect(historyEntry(page, 'Hoy', 'Superficies')).toHaveCount(0)
    await page.getByRole('button', { name: 'Qué toca' }).click()
    await expect(surfaces).toContainText('Llevas 50 %')
    await openTaskParts(surfaces)
    await expect(surfaces.getByRole('button', { name: 'Marcar Cocina como hecha' })).toHaveCount(0)
    await expect(surfaces.getByRole('button', { name: 'Marcar Salón como hecha' })).toBeVisible()
  })

  test('una puntual no vuelve si ya hay otra tarea con su nombre: lo dice', async ({ page }) => {
    await signIn(page, uniqueEmail())
    await task(page, 'Cepillar suelo').getByRole('button', { name: 'Marcar como hecha' }).click()
    await expect(task(page, 'Cepillar suelo')).toHaveCount(0)
    await page.getByRole('button', { name: 'Añadir tarea' }).click()
    const form = newTaskForm(page)
    await form.getByLabel('Nombre', { exact: true }).fill('Cepillar suelo')
    await form.getByLabel('Puntual').check()
    await form.getByRole('button', { name: 'Guardar' }).click()
    await expect(task(page, 'Cepillar suelo')).toBeVisible()

    await openHistory(page)
    await page.getByRole('button', { name: 'Deshacer Cepillar suelo' }).click()
    await expect(page.getByRole('alert')).toHaveText('Ya tienes una tarea con ese nombre.')
    await expect(page.getByRole('heading', { name: 'Histórico' })).toBeFocused()
  })

  test('si falla el guardado, la app lo dice y la vuelta sigue completada', async ({ page }) => {
    await signIn(page, uniqueEmail())
    await task(page, 'Baño').getByRole('button', { name: 'Marcar como hecha' }).click()
    await expect(task(page, 'Baño')).toContainText('Toca:')
    await page.route('**/rest/v1/rpc/undo_round*', (route) => route.abort('internetdisconnected'))

    await openHistory(page)
    await page.getByRole('button', { name: 'Deshacer Baño' }).click()
    // El aviso, bajo el título del histórico, donde queda el foco.
    await expect(page.getByRole('alert')).toHaveText('No se ha podido guardar. Revisa la conexión e inténtalo de nuevo.')
    await expect(page.getByRole('heading', { name: 'Histórico' })).toBeFocused()
    await expect(historyEntry(page, 'Hoy', 'Baño')).toContainText('Completada')
  })

  test.describe('en inglés', () => {
    test.use({ locale: 'en-US' })

    test('el botón sale en inglés', async ({ page }) => {
      await signInInEnglish(page, uniqueEmail())
      await taskInEnglish(page, 'Bathroom').getByRole('button', { name: 'Mark as done' }).click()
      await expect(taskInEnglish(page, 'Bathroom')).toContainText('Due:')
      await page.getByRole('button', { name: 'History' }).click()
      await expect(page.getByRole('button', { name: 'Undo Bathroom' })).toHaveText('Undo')
    })
  })
})
