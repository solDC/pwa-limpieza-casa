import { expect, test, type Page, type Route } from '@playwright/test'
import { newTaskForm, returnToApp, signIn, signInInEnglish, task, taskNames } from './helpers/app'
import { cancelTask } from './helpers/database'
import { openHistory } from './helpers/history'
import { uniqueEmail } from './helpers/mailbox'

/** Responde como Supabase con la sesión caducada (PGRST303, «JWT expired»). */
function sessionExpired(route: Route) {
  return route.fulfill({
    status: 401,
    contentType: 'application/json',
    body: JSON.stringify({ code: 'PGRST303', message: 'JWT expired', details: null, hint: null }),
  })
}

// US-62 · Lista vacía y volver a intentar (#122)
//
// Necesitan Supabase en local (npx supabase start): usan su buzón de pruebas.
// «Sin conexión» es cortar las peticiones a Supabase con page.route. La librería de Supabase
// reintenta unas veces antes de dar el fallo, así que las pruebas que esperan un fallo tienen
// más margen (test.slow()).

const DEFAULT_TASKS = ['Superficies', 'Baño', 'Aspirar cosas de Cati', 'Cristales y espejos', 'Cepillar suelo', 'Limpiar juntas']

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
    // Mientras sigue sin conexión: al pulsar, el botón dice «Cargando…» (lo anuncia el lector) y
    // conserva el foco; vuelve a fallar, sigue el aviso y el foco sigue en el botón.
    await retryButton(page).click()
    const busy = page.getByRole('button', { name: 'Cargando…' })
    await expect(busy).toBeFocused()
    await expect(page.getByRole('status').filter({ hasText: 'Cargando tus tareas…' })).toBeVisible()
    await expect(retryButton(page)).toBeFocused({ timeout: 20_000 })
    await expect(page.getByRole('alert')).toHaveText('No se han podido cargar tus tareas.')

    // Con conexión, sale la lista y el foco pasa a «Añadir tarea».
    await page.unroute('**/rest/v1/tasks*')
    await retryButton(page).click()
    await expect(task(page, 'Baño')).toBeVisible()
    await expect(page.getByRole('alert')).toHaveCount(0)
    await expect(retryButton(page)).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Añadir tarea' })).toBeFocused()
  })

  // US-47 · Con la sesión caducada, volver a intentarlo no sirve: hay que volver a entrar.
  test('si la sesión ha caducado al cargar la lista, lo dice y «Volver a entrar» lleva a entrar', async ({ page }) => {
    await signIn(page, uniqueEmail())
    await page.route('**/rest/v1/tasks*', sessionExpired)
    await page.reload()

    await expect(page.getByRole('alert')).toHaveText('Tu sesión ha caducado. Vuelve a entrar.')
    await expect(retryButton(page)).toHaveCount(0)
    await page.getByRole('button', { name: 'Volver a entrar' }).click()
    await expect(page.getByLabel('Correo electrónico')).toBeVisible()
  })

  test('si la sesión ha caducado al cargar el hogar, lo dice y «Volver a entrar» lleva a entrar', async ({ page }) => {
    await signIn(page, uniqueEmail())
    await page.route('**/rest/v1/households*', sessionExpired)
    await page.reload()

    await expect(page.getByRole('alert').filter({ hasText: 'Tu sesión ha caducado. Vuelve a entrar.' })).toBeVisible()
    await expect(retryButton(page)).toHaveCount(0)
    await page.getByRole('button', { name: 'Volver a entrar' }).click()
    await expect(page.getByLabel('Correo electrónico')).toBeVisible()
  })

  test('si al volver a intentar cargar el hogar la sesión ha caducado, el foco pasa a «Volver a entrar»', async ({
    page,
  }) => {
    test.slow()
    await signIn(page, uniqueEmail())
    await page.route('**/rest/v1/households*', (route) => route.abort('internetdisconnected'))
    await page.reload()
    await expect(retryButton(page)).toHaveCount(1, { timeout: 20_000 })

    await page.unroute('**/rest/v1/households*')
    await page.route('**/rest/v1/households*', sessionExpired)
    await retryButton(page).click()
    await expect(page.getByRole('button', { name: 'Volver a entrar' })).toBeFocused()
    await expect(retryButton(page)).toHaveCount(0)
  })

  test('si la sesión ha caducado al abrir el histórico, lo dice y «Volver a entrar» lleva a entrar', async ({ page }) => {
    await signIn(page, uniqueEmail())
    await page.route('**/rest/v1/task_rounds*', sessionExpired)
    await openHistory(page)

    await expect(page.getByRole('alert').filter({ hasText: 'Tu sesión ha caducado. Vuelve a entrar.' })).toBeVisible()
    await page.getByRole('button', { name: 'Volver a entrar' }).click()
    await expect(page.getByLabel('Correo electrónico')).toBeVisible()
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

    // Los dos avisos, y un solo botón.
    await expect(page.getByRole('alert').filter({ hasText: 'No se ha podido cargar tu hogar.' })).toBeVisible({ timeout: 20_000 })
    await expect(page.getByRole('alert').filter({ hasText: 'No se han podido cargar tus tareas.' })).toBeVisible({ timeout: 20_000 })
    await expect(retryButton(page)).toHaveCount(1)

    // Al pulsarlo, se reintentan los dos («Cargando…»), y no aparece el botón de la lista.
    await page.unroute(/\/rest\/v1\/(households|tasks)\?/)
    await retryButton(page).click()
    await expect(page.getByText('Cargando tus tareas…')).toBeVisible()
    await expect(retryButton(page)).toHaveCount(0)
    await expect(task(page, 'Baño')).toBeVisible()
    await expect(page.getByRole('button', { name: 'Añadir tarea' })).toBeVisible()
    await expect(page.getByRole('alert')).toHaveCount(0)
  })

  test('sin hogar, la lista vacía no invita a añadir una tarea (no se podría guardar)', async ({ page }) => {
    test.slow()
    const email = uniqueEmail()
    await signIn(page, email)
    for (const name of DEFAULT_TASKS) await cancelTask(email, name)
    await page.route('**/rest/v1/households*', (route) => route.abort('internetdisconnected'))
    await page.reload()

    await expect(page.getByRole('alert')).toHaveText('No se ha podido cargar tu hogar.', { timeout: 20_000 })
    await expect(page.getByText('No tienes tareas en «Qué toca». Añade una para empezar.')).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Añadir tarea' })).toHaveCount(0)
  })

  test('con la lista vacía y el formulario de tarea nueva abierto, el mensaje no sale', async ({ page }) => {
    const email = uniqueEmail()
    await signIn(page, email)
    for (const name of DEFAULT_TASKS) await cancelTask(email, name)
    await page.reload()
    await expect(page.getByText('No tienes tareas en «Qué toca». Añade una para empezar.')).toBeVisible()
    await expect(page.getByRole('list', { name: 'Tus tareas' })).toHaveCount(0)

    await page.getByRole('button', { name: 'Añadir tarea' }).click()
    await expect(newTaskForm(page)).toBeVisible()
    await expect(page.getByText('No tienes tareas en «Qué toca». Añade una para empezar.')).toHaveCount(0)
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
