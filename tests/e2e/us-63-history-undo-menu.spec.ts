import { expect, test, type Page } from '@playwright/test'
import { addDays } from '../../src/domain/dates'
import { describeHistoryDay } from '../../src/domain/history'
import {
  historyMenu,
  newTaskForm,
  signIn,
  signInInEnglish,
  task,
  taskInEnglish,
  todayInMadrid,
  undoFromHistory,
} from './helpers/app'
import { addPastRound, cancelTask, deleteRounds, setAllTasksCreatedOn } from './helpers/database'
import { uniqueEmail } from './helpers/mailbox'

// US-63 · «No la hice» y «Reactivar» en el menú del histórico, con plazo (#126)
//
// Necesitan Supabase en local (npx supabase start): usan su buzón de pruebas.
// Qué entradas se pueden deshacer, con todos los casos (cada frecuencia, nombres repetidos…),
// se prueba en tests/unit/domain/history.test.ts; el plazo en la base de datos, en
// tests/integration/undo-round-within-a-week.test.ts. Lo que pasa al deshacer, en
// us-43-undo-round.spec.ts y us-32-cancel-task.spec.ts.

/** Una entrada del histórico, en el día en que sale, por el nombre de la tarea. */
function historyEntry(page: Page, day: string, taskName: string) {
  return page
    .getByRole('region', { name: describeHistoryDay(day, todayInMadrid(), 'es'), exact: true })
    .getByRole('listitem')
    .filter({ has: page.getByText(taskName, { exact: true }) })
}

async function openHistory(page: Page) {
  await page.getByRole('button', { name: 'Histórico' }).click()
  await expect(page.getByRole('heading', { level: 2, name: 'Histórico' })).toBeVisible()
}

/** Entra con las tareas por defecto creadas hace un mes. */
async function signInWithOldTasks(page: Page) {
  const email = uniqueEmail()
  await signIn(page, email)
  await setAllTasksCreatedOn(email, addDays(todayInMadrid(), -30))
  await page.reload()
  await expect(task(page, 'Baño')).toBeVisible()
  return email
}

test.describe('US-63 · «No la hice» y «Reactivar» en el menú del histórico, con plazo', () => {
  test('lo que se puede deshacer tiene su menú de tres puntos, con «No la hice» o «Reactivar», y sin botón suelto', async ({
    page,
  }) => {
    const email = await signInWithOldTasks(page)
    await task(page, 'Baño').getByRole('button', { name: 'Marcar como hecha' }).click()
    await expect(task(page, 'Baño')).toContainText('· En 3 días')
    await cancelTask(email, 'Cristales y espejos')
    await openHistory(page)

    const today = todayInMadrid()
    const done = historyEntry(page, today, 'Baño')
    const cancelled = historyEntry(page, today, 'Cristales y espejos')
    // Ya no hay botón «Deshacer» en la tarjeta.
    await expect(page.getByRole('region', { name: 'Histórico' }).getByRole('button', { name: /^Deshacer/ })).toHaveCount(0)

    await done.getByRole('button', { name: 'Acciones de Baño' }).click()
    await expect(done.getByRole('button', { name: 'No la hice: Baño' })).toHaveText('No la hice')
    await expect(done.getByRole('button', { name: 'Reactivar: Baño' })).toHaveCount(0)
    await page.keyboard.press('Escape')
    await cancelled.getByRole('button', { name: 'Acciones de Cristales y espejos' }).click()
    await expect(cancelled.getByRole('button', { name: 'Reactivar: Cristales y espejos' })).toHaveText('Reactivar')
    await page.keyboard.press('Escape')

    // Lo que no se puede deshacer (una vuelta no completada) no tiene menú.
    const notCompleted = page.getByRole('listitem').filter({ hasText: 'No completada' }).first()
    await expect(notCompleted).toBeVisible()
    await expect(notCompleted.getByRole('button', { name: /^Acciones de/ })).toHaveCount(0)

    // Al pulsar, se deshace sin confirmación.
    await undoFromHistory(page, 'Baño', 'No la hice')
    await expect(historyEntry(page, today, 'Baño')).toHaveCount(0)
    await undoFromHistory(page, 'Cristales y espejos', 'Reactivar')
    await expect(historyEntry(page, today, 'Cristales y espejos')).toHaveCount(0)
    await page.getByRole('button', { name: 'Qué toca' }).click()
    await expect(task(page, 'Baño')).toContainText('de retraso')
    await expect(task(page, 'Cristales y espejos')).toBeVisible()
  })

  test('una vuelta completada se puede deshacer hasta 7 días después de hacerla, no más', async ({ page }) => {
    const email = await signInWithOldTasks(page)
    const today = todayInMadrid()
    const [sevenDaysAgo, eightDaysAgo] = [addDays(today, -7), addDays(today, -8)]
    // Baño (cada 3 días), hecho hace 7 días; Cristales y espejos (cada 30), hace 8.
    await addPastRound(email, 'Baño', { startsOn: sevenDaysAgo, dueBy: null, completedOn: sevenDaysAgo })
    await addPastRound(email, 'Cristales y espejos', { startsOn: eightDaysAgo, dueBy: null, completedOn: eightDaysAgo })
    await openHistory(page)

    await expect(historyEntry(page, sevenDaysAgo, 'Baño')).toContainText('Completada')
    await expect(historyMenu(page, 'Baño')).toBeVisible()
    await expect(historyEntry(page, eightDaysAgo, 'Cristales y espejos')).toContainText('Completada')
    await expect(historyMenu(page, 'Cristales y espejos')).toHaveCount(0)

    await undoFromHistory(page, 'Baño', 'No la hice')
    await expect(historyEntry(page, sevenDaysAgo, 'Baño')).toHaveCount(0)
  })

  test('una puntual no tiene «No la hice» si ya hay en «Qué toca» otra tarea con su nombre', async ({ page }) => {
    await signIn(page, uniqueEmail())
    await task(page, 'Cepillar suelo').getByRole('button', { name: 'Marcar como hecha' }).click()
    await expect(task(page, 'Cepillar suelo')).toHaveCount(0)
    await openHistory(page)
    await expect(historyMenu(page, 'Cepillar suelo')).toBeVisible()

    // Otra «Cepillar suelo», nueva.
    await page.getByRole('button', { name: 'Qué toca' }).click()
    await page.getByRole('button', { name: 'Añadir tarea' }).click()
    const form = newTaskForm(page)
    await form.getByLabel('Nombre', { exact: true }).fill('Cepillar suelo')
    await form.getByLabel('Puntual').check()
    await form.getByRole('button', { name: 'Guardar' }).click()
    await expect(task(page, 'Cepillar suelo')).toBeVisible()

    await openHistory(page)
    await expect(historyEntry(page, todayInMadrid(), 'Cepillar suelo')).toContainText('Completada')
    await expect(historyMenu(page, 'Cepillar suelo')).toHaveCount(0)
  })

  test('la cancelación de una tarea se puede deshacer siempre, sin plazo', async ({ page }) => {
    const email = await signInWithOldTasks(page)
    await cancelTask(email, 'Baño', 20)
    await page.reload()
    await openHistory(page)

    await expect(historyEntry(page, addDays(todayInMadrid(), -20), 'Baño')).toContainText('Cancelada')
    await undoFromHistory(page, 'Baño', 'Reactivar')
    await expect(page.getByText('Cancelada')).toHaveCount(0)
    await page.getByRole('button', { name: 'Qué toca' }).click()
    await expect(task(page, 'Baño')).toBeVisible()
  })

  test('si al pulsar «No la hice» ya no se puede (deshecha en otro dispositivo), la app lo dice y el histórico se pone al día', async ({
    page,
  }) => {
    const email = await signInWithOldTasks(page)
    await task(page, 'Baño').getByRole('button', { name: 'Marcar como hecha' }).click()
    await expect(task(page, 'Baño')).toContainText('· En 3 días')
    await openHistory(page)
    await expect(historyMenu(page, 'Baño')).toBeVisible()

    await deleteRounds(email, 'Baño')
    await undoFromHistory(page, 'Baño', 'No la hice')
    // La entrada ya no está: el aviso, bajo el título, donde queda el foco.
    await expect(page.getByRole('alert')).toContainText('ha cambiado')
    await expect(page.getByRole('heading', { name: 'Histórico' })).toBeFocused()
    await expect(historyEntry(page, todayInMadrid(), 'Baño')).toHaveCount(0)
  })

  test('si pasa el plazo con el histórico abierto, «No la hice» desaparece', async ({ page }) => {
    // El reloj del navegador, controlado desde el principio, para pasar al día siguiente con la
    // pantalla abierta (la base de datos sigue con el día de verdad).
    await page.clock.install()
    const email = await signInWithOldTasks(page)
    const sevenDaysAgo = addDays(todayInMadrid(), -7)
    await addPastRound(email, 'Baño', { startsOn: sevenDaysAgo, dueBy: null, completedOn: sevenDaysAgo })
    await openHistory(page)
    await expect(historyMenu(page, 'Baño')).toBeVisible()

    await page.clock.fastForward('24:00:00')
    await expect(historyMenu(page, 'Baño')).toHaveCount(0)
  })

  test.describe('en inglés', () => {
    test.use({ locale: 'en-US' })

    test('«Not done» y «Reactivate»', async ({ page }) => {
      const email = uniqueEmail()
      await signInInEnglish(page, email)
      await taskInEnglish(page, 'Bathroom').getByRole('button', { name: 'Mark as done' }).click()
      await expect(taskInEnglish(page, 'Bathroom')).toContainText('· In 3 days')
      await cancelTask(email, 'Cristales y espejos')
      await page.reload()
      await page.getByRole('button', { name: 'History' }).click()
      await historyMenu(page, 'Bathroom').click()
      await expect(page.getByRole('button', { name: 'Not done: Bathroom' })).toHaveText('Not done')
      await expect(page.getByRole('button', { name: 'Reactivate: Bathroom' })).toHaveCount(0)
      await page.keyboard.press('Escape')
      await historyMenu(page, 'Windows and mirrors').click()
      await expect(page.getByRole('button', { name: 'Reactivate: Windows and mirrors' })).toHaveText('Reactivate')
    })
  })
})
