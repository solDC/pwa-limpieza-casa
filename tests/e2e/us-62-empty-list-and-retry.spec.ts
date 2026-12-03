import { expect, test, type Page } from '@playwright/test'
import { newTaskForm, signIn, signInInEnglish, task, taskNames } from './helpers/app'
import { cancelTask } from './helpers/database'
import { uniqueEmail } from './helpers/mailbox'

// US-62 · Lista vacía y volver a intentar (#122)
//
// Necesitan Supabase en local (npx supabase start): usan su buzón de pruebas.
// «Sin conexión» es cortar las peticiones a Supabase con page.route. La librería de Supabase
// reintenta unas veces antes de dar el fallo, así que las pruebas que esperan un fallo tienen
// más margen (test.slow()).

const DEFAULT_TASKS = ['Superficies', 'Baño', 'Aspirar cosas de Cati', 'Cristales y espejos', 'Cepillar suelo', 'Limpiar juntas']

/** Como si la app volviera a verse después de estar en segundo plano (US-55). */
function returnToApp(page: Page) {
  return page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
}

function retryButton(page: Page) {
  return page.getByRole('button', { name: 'Volver a intentar' })
}

test.describe('US-62 · Lista vacía y volver a intentar', () => {
  test('si no queda ninguna tarea en «Qué toca», la lista lo dice y deja añadir una', async ({ page }) => {
    const email = uniqueEmail()
    await signIn(page, email)
    for (const name of DEFAULT_TASKS) await cancelTask(email, name)
    await page.reload()

    await expect(page.getByText('No tienes tareas en «Qué toca». Añade una para empezar.')).toBeVisible()
    await expect(taskNames(page)).toHaveCount(0)
    await page.getByRole('button', { name: 'Añadir tarea' }).click()
    const form = newTaskForm(page)
    await form.getByLabel('Nombre', { exact: true }).fill('Limpiar el horno')
    await form.getByLabel('Puntual').check()
    await form.getByRole('button', { name: 'Guardar' }).click()

    await expect(task(page, 'Limpiar el horno')).toBeVisible()
    await expect(page.getByText('No tienes tareas en «Qué toca». Añade una para empezar.')).toHaveCount(0)
  })

  test('si no se puede cargar la lista, lo dice y «Volver a intentar» la vuelve a cargar', async ({ page }) => {
    test.slow()
    await signIn(page, uniqueEmail())
    await page.route('**/rest/v1/tasks*', (route) => route.abort('internetdisconnected'))
    await page.reload()

    await expect(page.getByRole('alert')).toHaveText('No se han podido cargar tus tareas.', { timeout: 20_000 })
    await expect(retryButton(page)).toBeVisible()
    // Mientras sigue sin conexión, vuelve a fallar y sigue el aviso.
    await retryButton(page).click()
    await expect(retryButton(page)).toBeEnabled({ timeout: 20_000 })
    await expect(page.getByRole('alert')).toHaveText('No se han podido cargar tus tareas.')

    await page.unroute('**/rest/v1/tasks*')
    await retryButton(page).click()
    await expect(task(page, 'Baño')).toBeVisible()
    await expect(page.getByRole('alert')).toHaveCount(0)
    await expect(retryButton(page)).toHaveCount(0)
  })

  test('si no se puede cargar el hogar, lo dice, no sale «Añadir tarea», y «Volver a intentar» lo vuelve a cargar', async ({
    page,
  }) => {
    test.slow()
    await signIn(page, uniqueEmail())
    await page.route('**/rest/v1/households*', (route) => route.abort('internetdisconnected'))
    await page.reload()

    await expect(page.getByRole('alert')).toHaveText('No se ha podido cargar tu hogar.', { timeout: 20_000 })
    await expect(page.getByRole('button', { name: 'Añadir tarea' })).toHaveCount(0)
    await expect(retryButton(page)).toHaveCount(1)

    await page.unroute('**/rest/v1/households*')
    await retryButton(page).click()
    await expect(page.getByRole('button', { name: 'Añadir tarea' })).toBeVisible()
    await expect(page.getByRole('alert')).toHaveCount(0)
  })

  test('si no se pueden cargar ni el hogar ni la lista, sale un solo «Volver a intentar», que carga los dos', async ({
    page,
  }) => {
    test.slow()
    await signIn(page, uniqueEmail())
    await page.route(/\/rest\/v1\/(households|tasks)\?/, (route) => route.abort('internetdisconnected'))
    await page.reload()

    await expect(page.getByRole('alert').first()).toBeVisible({ timeout: 20_000 })
    await expect(retryButton(page)).toBeVisible({ timeout: 20_000 })
    await expect(retryButton(page)).toHaveCount(1)

    await page.unroute(/\/rest\/v1\/(households|tasks)\?/)
    await retryButton(page).click()
    await expect(task(page, 'Baño')).toBeVisible()
    await expect(page.getByRole('button', { name: 'Añadir tarea' })).toBeVisible()
    await expect(page.getByRole('alert')).toHaveCount(0)
  })

  test('si no se pudo cargar el hogar, al volver a la app con conexión se carga solo', async ({ page }) => {
    test.slow()
    await signIn(page, uniqueEmail())
    await page.route('**/rest/v1/households*', (route) => route.abort('internetdisconnected'))
    await page.reload()
    await expect(page.getByRole('alert')).toHaveText('No se ha podido cargar tu hogar.', { timeout: 20_000 })

    await page.unroute('**/rest/v1/households*')
    await returnToApp(page)
    await expect(page.getByRole('button', { name: 'Añadir tarea' })).toBeVisible()
    await expect(page.getByRole('alert')).toHaveCount(0)
  })

  test.describe('en inglés', () => {
    test.use({ locale: 'en-US' })

    test('«You have no tasks…» y «Try again»', async ({ page }) => {
      test.slow()
      const email = uniqueEmail()
      await signInInEnglish(page, email)
      for (const name of DEFAULT_TASKS) await cancelTask(email, name)
      await page.reload()
      await expect(page.getByText('You have no tasks in What’s due. Add one to get started.')).toBeVisible()

      await page.route('**/rest/v1/tasks*', (route) => route.abort('internetdisconnected'))
      await page.reload()
      await expect(page.getByRole('button', { name: 'Try again' })).toBeVisible({ timeout: 20_000 })
    })
  })
})
