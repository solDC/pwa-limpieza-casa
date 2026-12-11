import { expect, test } from '@playwright/test'
import { addDays } from '../../src/domain/dates'
import {
  historyAction,
  newTaskForm,
  openTaskParts,
  partsToggle,
  returnToApp,
  signIn,
  signInInEnglish,
  signInWithTasksFrom,
  task,
  taskInEnglish,
  todayInMadrid,
  undoFromHistory,
} from './helpers/app'
import { addPastRound, makeIntervalWithPartDoneDaysAgo } from './helpers/database'
import { dueOn } from './helpers/due'
import { uniqueEmail } from './helpers/mailbox'
import { historyEntry, openHistory } from './helpers/history'

// US-43 · Deshacer una tarea marcada como hecha (#62)
//
// Necesitan Supabase en local (npx supabase start): usan su buzón de pruebas.
// Desde la US-63, se deshace con «No la hice» (desde la US-73, el icono de la entrada), y solo
// hasta 7 días después de hacerla: eso se prueba en tests/e2e/us-63-history-undo-menu.spec.ts.

test.describe('US-43 · Deshacer una tarea marcada como hecha', () => {
  test('en el histórico, solo la última vuelta completada de cada tarea se puede deshacer', async ({ page }) => {
    const email = await signInWithTasksFrom(page, 30)
    // Baño (cada 3 días), hecho hace 10 días y hoy.
    const tenDaysAgo = addDays(todayInMadrid(), -10)
    await addPastRound(email, 'Baño', { startsOn: tenDaysAgo, dueBy: null, completedOn: tenDaysAgo })
    await page.reload()
    await task(page, 'Baño').getByRole('button', { name: 'Marcar Baño como hecha' }).click()
    await expect(task(page, 'Baño')).toContainText('· En 3 días')

    await openHistory(page)
    const today = historyEntry(page, todayInMadrid(), 'Baño')
    await expect(today).toContainText('Completada')
    // Solo la de hoy tiene «No la hice» (US-63; desde la US-73, un icono en la tarjeta).
    await expect(today.getByRole('button', { name: 'No la hice: Baño' })).toBeVisible()
    await expect(historyAction(page, 'Baño')).toHaveCount(1)
  })

  test('al deshacer, la vuelta sale del histórico y en «Qué toca» la tarea vuelve a como estaba', async ({ page }) => {
    const email = await signInWithTasksFrom(page, 30)
    const tenDaysAgo = addDays(todayInMadrid(), -10)
    await addPastRound(email, 'Baño', { startsOn: tenDaysAgo, dueBy: null, completedOn: tenDaysAgo })
    await page.reload()
    // Antes de marcarla: hecha hace 10 días, cada 3 días, va con retraso.
    await expect(task(page, 'Baño')).toContainText('de retraso')
    await task(page, 'Baño').getByRole('button', { name: 'Marcar Baño como hecha' }).click()
    await expect(task(page, 'Baño')).toContainText(dueOn(addDays(todayInMadrid(), 3)))

    await openHistory(page)
    await undoFromHistory(page, 'Baño', 'No la hice')
    await expect(historyEntry(page, todayInMadrid(), 'Baño')).toHaveCount(0)

    await page.getByRole('button', { name: 'Qué toca' }).click()
    await expect(task(page, 'Baño')).toContainText('de retraso')
    await page.reload()
    await expect(task(page, 'Baño')).toContainText('de retraso')
  })

  test('una puntual deshecha vuelve a aparecer en «Qué toca»', async ({ page }) => {
    await signIn(page, uniqueEmail())
    await task(page, 'Cepillar suelo').getByRole('button', { name: 'Marcar Cepillar suelo como hecha' }).click()
    await expect(task(page, 'Cepillar suelo')).toHaveCount(0)

    await openHistory(page)
    await undoFromHistory(page, 'Cepillar suelo', 'No la hice')
    await expect(historyEntry(page, todayInMadrid(), 'Cepillar suelo')).toHaveCount(0)
    await page.getByRole('button', { name: 'Qué toca' }).click()
    await expect(task(page, 'Cepillar suelo')).toContainText('Sin fecha')
  })

  test('en una tarea con partes, quedan sin hacer las partes marcadas el día en que se terminó', async ({ page }) => {
    await signInWithTasksFrom(page, 30)
    const surfaces = task(page, 'Superficies')
    await openTaskParts(surfaces)
    await surfaces.getByRole('button', { name: 'Marcar todo como hecho' }).click()
    // La vuelta se cierra: el aviso dice cuándo vuelve a tocar, no lo que se lleva (US-61).
    await expect(surfaces.getByRole('status')).toHaveText(/^(?!Llevas).+/)

    await openHistory(page)
    await undoFromHistory(page, 'Superficies', 'No la hice')
    await expect(historyEntry(page, todayInMadrid(), 'Superficies')).toHaveCount(0)
    await page.getByRole('button', { name: 'Qué toca' }).click()
    await expect(partsToggle(surfaces)).toHaveAccessibleName(/ · 0 %$/)
    await openTaskParts(surfaces)
    await expect(surfaces.getByRole('button', { name: 'Marcar Cocina de Superficies como hecha' })).toBeVisible()
  })

  test('las partes marcadas en días anteriores siguen hechas', async ({ page }) => {
    const email = await signInWithTasksFrom(page, 30)
    // Superficies, de cada 7 días, con la cocina hecha hace dos días; hoy, el resto.
    await makeIntervalWithPartDoneDaysAgo(email, 'Superficies', 'Cocina', 2)
    await page.reload()
    const surfaces = task(page, 'Superficies')
    await expect(partsToggle(surfaces)).toHaveAccessibleName(/ · 50 %$/)
    await openTaskParts(surfaces)
    await surfaces.getByRole('button', { name: 'Marcar todo como hecho' }).click()
    await expect(surfaces).toContainText(dueOn(addDays(todayInMadrid(), 7)))

    await openHistory(page)
    await undoFromHistory(page, 'Superficies', 'No la hice')
    await expect(historyEntry(page, todayInMadrid(), 'Superficies')).toHaveCount(0)
    await page.getByRole('button', { name: 'Qué toca' }).click()
    await expect(partsToggle(surfaces)).toHaveAccessibleName(/ · 50 %$/)
    await openTaskParts(surfaces)
    await expect(surfaces.getByRole('button', { name: 'Marcar Cocina de Superficies como hecha' })).toHaveCount(0)
    await expect(surfaces.getByRole('button', { name: 'Marcar Salón de Superficies como hecha' })).toBeVisible()
  })

  test('una puntual no se puede deshacer si ya hay otra tarea con su nombre (US-63: no tiene «No la hice»)', async ({
    page,
  }) => {
    await signIn(page, uniqueEmail())
    await task(page, 'Cepillar suelo').getByRole('button', { name: 'Marcar Cepillar suelo como hecha' }).click()
    await expect(task(page, 'Cepillar suelo')).toHaveCount(0)
    await page.getByRole('button', { name: 'Añadir tarea' }).click()
    const form = newTaskForm(page)
    await form.getByLabel('Nombre', { exact: true }).fill('Cepillar suelo')
    await form.getByLabel('Puntual').check()
    await form.getByRole('button', { name: 'Guardar' }).click()
    await expect(task(page, 'Cepillar suelo')).toBeVisible()

    await openHistory(page)
    await expect(historyEntry(page, todayInMadrid(), 'Cepillar suelo')).toContainText('Completada')
    await expect(historyAction(page, 'Cepillar suelo')).toHaveCount(0)
  })

  test('si se guarda pero no se puede poner al día el histórico, se queda lo que había y lo dice', async ({ page }) => {
    await signIn(page, uniqueEmail())
    await task(page, 'Baño').getByRole('button', { name: 'Marcar Baño como hecha' }).click()
    await expect(task(page, 'Baño')).toContainText('· En 3 días')
    await openHistory(page)
    await expect(historyEntry(page, todayInMadrid(), 'Baño')).toContainText('Completada')
    // «No la hice» se guarda, pero en cuanto responde la recarga falla (un fallo del servidor:
    // si fuera de la red, supabase-js reintentaría las lecturas durante unos segundos).
    await page.route('**/rest/v1/rpc/undo_round*', async (route) => {
      const response = await route.fetch()
      await page.route('**/rest/v1/tasks*', (reload) => reload.fulfill({ status: 500, json: { message: 'error' } }))
      await route.fulfill({ response })
    })
    await undoFromHistory(page, 'Baño', 'No la hice')

    await expect(
      page.getByText('Se ha guardado, pero no se ha podido poner al día el histórico. Vuelve a cargar la página para verlo.'),
    ).toBeVisible()
    await expect(page.getByText('No se ha podido cargar el histórico.')).toHaveCount(0)
    await expect(historyEntry(page, todayInMadrid(), 'Baño')).toBeVisible()
    // Lo que se ve no está al día: los iconos se desactivan, para no deshacer otra vez lo deshecho.
    await expect(historyAction(page, 'Baño')).toBeDisabled()

    // Al volver la conexión, se pone al día al volver a la app (US-55), y el aviso se va.
    await page.unrouteAll()
    await returnToApp(page)
    await expect(historyEntry(page, todayInMadrid(), 'Baño')).toHaveCount(0)
    await expect(page.getByText('Se ha guardado, pero no se ha podido poner al día el histórico.', { exact: false })).toHaveCount(0)
  })

  test('si falla el guardado, la app lo dice y la vuelta sigue completada', async ({ page }) => {
    await signIn(page, uniqueEmail())
    await task(page, 'Baño').getByRole('button', { name: 'Marcar Baño como hecha' }).click()
    await expect(task(page, 'Baño')).toContainText('· En 3 días')
    await page.route('**/rest/v1/rpc/undo_round*', (route) => route.abort('internetdisconnected'))

    await openHistory(page)
    await undoFromHistory(page, 'Baño', 'No la hice')
    // US-63 · El aviso, en la tarjeta, que sigue completada; el foco, en su icono (US-73).
    const entry = historyEntry(page, todayInMadrid(), 'Baño')
    await expect(entry).toContainText('Completada')
    await expect(entry.getByRole('alert')).toHaveText('No se ha podido guardar. Revisa la conexión e inténtalo de nuevo.')
    await expect(page.getByRole('alert')).toHaveCount(1)
    await expect(historyAction(page, 'Baño')).toBeFocused()
  })

  test.describe('en inglés', () => {
    test.use({ locale: 'en-US' })

    test('«No la hice» sale en inglés: «Not done»', async ({ page }) => {
      await signInInEnglish(page, uniqueEmail())
      await taskInEnglish(page, 'Bathroom').getByRole('button', { name: 'Mark Bathroom as done' }).click()
      await expect(taskInEnglish(page, 'Bathroom')).toContainText('· In 3 days')
      await page.getByRole('button', { name: 'History' }).click()
      await expect(page.getByRole('button', { name: 'Not done: Bathroom' })).toHaveAttribute('title', 'Not done')
    })
  })
})
