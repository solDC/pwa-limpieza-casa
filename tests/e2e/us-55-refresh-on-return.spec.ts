import { expect, test, type Page } from '@playwright/test'
import { addDays, formatShortDate } from '../../src/domain/dates'
import { describeHistoryDay } from '../../src/domain/history'
import { newTaskForm, openTaskActions, signIn, task, todayInMadrid } from './helpers/app'
import { addPastRound, completeOneOffTask, setTaskDueOn } from './helpers/database'
import { uniqueEmail } from './helpers/mailbox'

// US-55 · La lista se pone al día al volver a la app (#98)
//
// Necesitan Supabase en local (npx supabase start): usan su buzón de pruebas.
// «Otro dispositivo» es la base de datos directamente (helpers/database.ts). Volver a la app
// (abrirla desde la pantalla de inicio o volver a su pestaña) se simula con el evento que da
// el navegador, como en las pruebas de «hoy» (us-28) y del aviso de versión nueva.

/** Como si la app volviera a verse después de estar en segundo plano. */
function returnToApp(page: Page) {
  return page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
}

/** Cambia, como desde otro dispositivo: Baño hecho hoy, Cepillar suelo hecha y una fecha a Limpiar juntas. */
async function changeOnAnotherDevice(email: string) {
  const today = todayInMadrid()
  await addPastRound(email, 'Baño', { startsOn: today, dueBy: null, completedOn: today })
  await completeOneOffTask(email, 'Cepillar suelo')
  await setTaskDueOn(email, 'Limpiar juntas', addDays(today, 5))
}

test.describe('US-55 · La lista se pone al día al volver a la app', () => {
  test('al volver a la app, la lista muestra lo guardado, también lo cambiado en otro dispositivo', async ({ page }) => {
    const email = uniqueEmail()
    await signIn(page, email)
    await expect(task(page, 'Cepillar suelo')).toBeVisible()
    await changeOnAnotherDevice(email)
    // Sin volver, la lista sigue como estaba.
    await expect(task(page, 'Cepillar suelo')).toBeVisible()

    await returnToApp(page)
    const today = todayInMadrid()
    await expect(task(page, 'Cepillar suelo')).toHaveCount(0)
    await expect(task(page, 'Baño')).toContainText(`Toca: ${formatShortDate(addDays(today, 3), 'es')}`)
    await expect(task(page, 'Limpiar juntas')).toContainText(formatShortDate(addDays(today, 5), 'es'))
  })

  test('si no se puede poner al día (sin conexión), sigue mostrando la lista que tenía, sin aviso', async ({ page }) => {
    const email = uniqueEmail()
    await signIn(page, email)
    await expect(task(page, 'Cepillar suelo')).toBeVisible()
    await changeOnAnotherDevice(email)
    await page.route('**/rest/v1/tasks*', (route) => route.abort('internetdisconnected'))

    const failed = page.waitForEvent('requestfailed', (request) => request.url().includes('/rest/v1/tasks'))
    await returnToApp(page)
    await failed
    await expect(task(page, 'Cepillar suelo')).toBeVisible()
    await expect(task(page, 'Baño')).toBeVisible()
    await expect(page.getByRole('alert')).toHaveCount(0)

    // Con conexión otra vez, al volver se pone al día.
    await page.unroute('**/rest/v1/tasks*')
    await returnToApp(page)
    await expect(task(page, 'Cepillar suelo')).toHaveCount(0)
  })

  test('si al volver hay un formulario abierto, no se pierde lo escrito', async ({ page }) => {
    const email = uniqueEmail()
    await signIn(page, email)
    // Una tarea nueva a medias y la fecha de Limpiar juntas a medias.
    await page.getByRole('button', { name: 'Añadir tarea' }).click()
    await newTaskForm(page).getByLabel('Nombre', { exact: true }).fill('Limpiar el horno')
    await openTaskActions(task(page, 'Limpiar juntas'))
    await page.getByRole('button', { name: 'Poner fecha a Limpiar juntas' }).click()
    const dueOnForm = page.getByRole('form', { name: 'Fecha de Limpiar juntas' })
    const date = addDays(todayInMadrid(), 2)
    await dueOnForm.getByLabel('Fecha', { exact: true }).fill(date)
    // Mientras, en otro dispositivo, se hace Baño.
    const today = todayInMadrid()
    await addPastRound(email, 'Baño', { startsOn: today, dueBy: null, completedOn: today })

    await returnToApp(page)
    await expect(task(page, 'Baño')).toContainText(`Toca: ${formatShortDate(addDays(today, 3), 'es')}`)
    await expect(newTaskForm(page).getByLabel('Nombre', { exact: true })).toHaveValue('Limpiar el horno')
    await expect(dueOnForm.getByLabel('Fecha', { exact: true })).toHaveValue(date)
  })

  test('con el histórico abierto, al volver también se pone al día', async ({ page }) => {
    const email = uniqueEmail()
    await signIn(page, email)
    await page.getByRole('button', { name: 'Histórico' }).click()
    await expect(page.getByText('Aún no hay nada en el histórico.')).toBeVisible()
    await completeOneOffTask(email, 'Cepillar suelo')

    await returnToApp(page)
    const today = todayInMadrid()
    const todayGroup = page.getByRole('region', { name: describeHistoryDay(today, today, 'es'), exact: true })
    const entry = todayGroup.getByRole('listitem').filter({ hasText: 'Cepillar suelo' })
    await expect(entry).toContainText('Completada')

    // Sin conexión, se queda lo que había, sin aviso.
    await page.route('**/rest/v1/task_rounds*', (route) => route.abort('internetdisconnected'))
    const failed = page.waitForEvent('requestfailed', (request) => request.url().includes('/rest/v1/task_rounds'))
    await returnToApp(page)
    await failed
    await expect(entry).toContainText('Completada')
    await expect(page.getByRole('alert')).toHaveCount(0)
  })
})
