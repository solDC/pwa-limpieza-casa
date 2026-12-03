import { expect, test, type Page } from '@playwright/test'
import { addDays, formatShortDate } from '../../src/domain/dates'
import { describeHistoryDay } from '../../src/domain/history'
import { newTaskForm, openTaskActions, openTaskParts, signIn, task, todayInMadrid } from './helpers/app'
import { addPastRound, completeOneOffTask, setAllTasksCreatedOn, setTaskDueOn } from './helpers/database'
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

/** Espera a que se pinte lo que haya cambiado (dos fotogramas). */
function nextPaint(page: Page) {
  return page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))))
}

/** Espera a que lleguen todas las peticiones con las que se carga el histórico. */
function historyReloaded(page: Page) {
  const paths = ['/tasks?', '/task_rounds?', '/history_part_completions?', '/task_frequency_periods?', '/task_parts?', '/task_part_periods?']
  return Promise.all(paths.map((path) => page.waitForResponse((response) => response.url().includes(`/rest/v1${path}`))))
}

/** Entra con las tareas por defecto creadas hace `days` días. */
async function signInWithTasksFrom(page: Page, days: number) {
  const email = uniqueEmail()
  await signIn(page, email)
  await setAllTasksCreatedOn(email, addDays(todayInMadrid(), -days))
  await page.reload()
  await expect(task(page, 'Superficies')).toBeVisible()
  return email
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
    await nextPaint(page)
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
    await nextPaint(page)
    await expect(entry).toContainText('Completada')
    await expect(page.getByRole('alert')).toHaveCount(0)
  })

  test('también las partes hechas en otro dispositivo', async ({ page }) => {
    await signInWithTasksFrom(page, 30)
    // El otro dispositivo: otra pestaña con la misma cuenta, que marca la cocina de Superficies.
    const other = await page.context().newPage()
    await other.goto('/')
    const otherSurfaces = task(other, 'Superficies')
    await openTaskParts(otherSurfaces)
    await otherSurfaces.getByRole('button', { name: 'Marcar Cocina como hecha' }).click()
    await expect(otherSurfaces).toContainText('Llevas 50 %')
    await other.close()

    await expect(task(page, 'Superficies').getByRole('button', { name: /^Partes · 0 %$/ })).toBeVisible()
    await returnToApp(page)
    await expect(task(page, 'Superficies').getByRole('button', { name: /^Partes · 50 %$/ })).toBeVisible()
  })

  test('si la primera carga no llega y al volver falla, dice que no se ha podido cargar (no se queda cargando); al volver con conexión, sale la lista', async ({
    page,
  }) => {
    // Espera los reintentos de la librería de Supabase: más margen que el de siempre.
    test.slow()
    await signIn(page, uniqueEmail())
    // La primera carga, al recargar la página, tarda; la de al volver, falla.
    let requests = 0
    await page.route('**/rest/v1/tasks*', async (route) => {
      requests += 1
      if (requests === 1) {
        await new Promise((resolve) => setTimeout(resolve, 2000))
        return route.continue().catch(() => undefined)
      }
      return route.abort('internetdisconnected')
    })
    await page.reload()
    await expect(page.getByText('Cargando tus tareas…')).toBeVisible()
    await returnToApp(page)
    // La librería de Supabase reintenta unas veces antes de dar el fallo.
    await expect(page.getByRole('alert')).toHaveText('No se han podido cargar tus tareas.', { timeout: 20_000 })

    await page.unroute('**/rest/v1/tasks*')
    await returnToApp(page)
    await expect(task(page, 'Baño')).toBeVisible()
    await expect(page.getByRole('alert')).toHaveCount(0)
  })

  test('en el histórico, al volver se conservan las semanas cargadas con «Ver más»', async ({ page }) => {
    await signInWithTasksFrom(page, 60)
    await page.getByRole('button', { name: 'Histórico' }).click()
    await page.getByRole('button', { name: 'Ver más' }).click()
    await expect(page.getByText('Últimas 8 semanas')).toBeVisible()

    const reloaded = historyReloaded(page)
    await returnToApp(page)
    await reloaded
    await nextPaint(page)
    await expect(page.getByText('Últimas 8 semanas')).toBeVisible()
  })

  test('si se vuelve a la app mientras carga «Ver más» y la recarga falla, «Ver más» no se queda bloqueado', async ({
    page,
  }) => {
    // Espera los reintentos de la librería de Supabase: más margen que el de siempre.
    test.slow()
    await signInWithTasksFrom(page, 90)
    await page.getByRole('button', { name: 'Histórico' }).click()
    await expect(page.getByText('Últimas 4 semanas')).toBeVisible()
    // «Ver más» tarda; la recarga al volver, falla.
    let requests = 0
    await page.route('**/rest/v1/task_rounds*', async (route) => {
      requests += 1
      if (requests === 1) {
        await new Promise((resolve) => setTimeout(resolve, 2000))
        return route.continue().catch(() => undefined)
      }
      return route.abort('internetdisconnected')
    })
    await page.getByRole('button', { name: 'Ver más' }).click()
    await expect(page.getByRole('button', { name: 'Cargando…' })).toBeDisabled()
    await returnToApp(page)

    // La librería de Supabase reintenta unas veces antes de dar el fallo.
    await expect(page.getByRole('button', { name: 'Ver más' })).toBeEnabled({ timeout: 20_000 })
    await page.unroute('**/rest/v1/task_rounds*')
    await page.getByRole('button', { name: 'Ver más' }).click()
    await expect(page.getByText('Últimas 8 semanas')).toBeVisible()
  })

  test('si se vuelve otro día con el histórico abierto, sale lo de hoy', async ({ page }) => {
    // El navegador cree que es ayer; la base de datos, que es hoy.
    const today = todayInMadrid()
    const yesterday = addDays(today, -1)
    await page.clock.setFixedTime(new Date(`${yesterday}T12:00:00Z`))
    const email = uniqueEmail()
    await signIn(page, email)
    await page.getByRole('button', { name: 'Histórico' }).click()
    await expect(page.getByText('Aún no hay nada en el histórico.')).toBeVisible()
    await completeOneOffTask(email, 'Cepillar suelo')

    // Al día siguiente, vuelve a la app.
    await page.clock.setFixedTime(new Date(`${today}T12:00:00Z`))
    await returnToApp(page)
    const todayGroup = page.getByRole('region', { name: 'Hoy', exact: true })
    await expect(todayGroup.getByRole('listitem').filter({ hasText: 'Cepillar suelo' })).toContainText('Completada')
  })
})
