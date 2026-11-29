import { expect, test, type Page } from '@playwright/test'
import { newTaskForm, openTaskActions, signIn, signInInEnglish, task, taskActions, taskInEnglish, taskNames } from './helpers/app'
import { uniqueEmail } from './helpers/mailbox'

// US-32 · Cancelar una tarea (#41)
//
// Necesitan Supabase en local (npx supabase start): usan su buzón de pruebas.

function cancelForm(page: Page, taskName: string) {
  return page.getByRole('form', { name: `Cancelar ${taskName}` })
}

async function openCancelForm(page: Page, taskName: string) {
  await openTaskActions(task(page, taskName))
  await page.getByRole('button', { name: `Cancelar ${taskName}`, exact: true }).click()
  await expect(cancelForm(page, taskName)).toBeVisible()
  return cancelForm(page, taskName)
}

test.describe('US-32 · Cancelar una tarea', () => {
  test('la app pide confirmación antes de cancelar; con «No», se queda como estaba', async ({ page }) => {
    await signIn(page, uniqueEmail())
    const form = await openCancelForm(page, 'Baño')
    await expect(form).toContainText('¿Cancelar «Baño»? Dejará de salir en «Qué toca». Lo que ya hiciste sigue en el histórico.')
    // El foco empieza en «No», que es lo que menos cuesta si se pulsa sin querer.
    await expect(form.getByRole('button', { name: 'No' })).toBeFocused()

    await form.getByRole('button', { name: 'No' }).click()
    await expect(cancelForm(page, 'Baño')).toHaveCount(0)
    await expect(task(page, 'Baño')).toBeVisible()
    await expect(taskActions(task(page, 'Baño'))).toBeFocused()
  })

  test('una tarea cancelada deja de aparecer en «Qué toca», también al volver a entrar', async ({ page }) => {
    await signIn(page, uniqueEmail())
    await expect(task(page, 'Baño')).toBeVisible()
    const before = await taskNames(page).allTextContents()
    const form = await openCancelForm(page, 'Baño')
    await form.getByRole('button', { name: 'Cancelar tarea' }).click()

    await expect(task(page, 'Baño')).toHaveCount(0)
    await expect(taskNames(page)).toHaveText(before.filter((name) => name !== 'Baño'))
    // El foco pasa al nombre de la tarea siguiente, en lugar de perderse.
    const next = before[before.indexOf('Baño') + 1]
    await expect(task(page, next).getByRole('heading', { level: 3 })).toBeFocused()

    await page.reload()
    await expect(taskNames(page)).toHaveText(before.filter((name) => name !== 'Baño'))
  })

  test('lo que ya se hizo sigue en el histórico', async ({ page }) => {
    await signIn(page, uniqueEmail())
    await task(page, 'Baño').getByRole('button', { name: 'Marcar como hecha' }).click()
    await expect(task(page, 'Baño')).toContainText('Toca:')
    const form = await openCancelForm(page, 'Baño')
    await form.getByRole('button', { name: 'Cancelar tarea' }).click()
    await expect(task(page, 'Baño')).toHaveCount(0)

    await page.getByRole('button', { name: 'Histórico' }).click()
    const todayGroup = page.getByRole('region', { name: 'Hoy', exact: true })
    await expect(todayGroup.getByRole('listitem').filter({ hasText: 'Baño' }).filter({ hasText: 'Completada' })).toBeVisible()
  })

  test('en el histórico, la tarea sale como «Cancelada» el día en que se cancela; con «Deshacer», vuelve a «Qué toca»', async ({
    page,
  }) => {
    await signIn(page, uniqueEmail())
    const form = await openCancelForm(page, 'Baño')
    await form.getByRole('button', { name: 'Cancelar tarea' }).click()
    await expect(task(page, 'Baño')).toHaveCount(0)

    await page.getByRole('button', { name: 'Histórico' }).click()
    const cancelled = page.getByRole('region', { name: 'Hoy', exact: true }).getByRole('listitem').filter({ hasText: 'Cancelada' })
    await expect(cancelled).toHaveText(/^Baño\s*Cancelada\s*Deshacer$/)
    await cancelled.getByRole('button', { name: 'Deshacer la cancelación de Baño' }).click()
    await expect(page.getByText('Cancelada')).toHaveCount(0)

    await page.getByRole('button', { name: 'Qué toca' }).click()
    await expect(task(page, 'Baño')).toBeVisible()
    await page.reload()
    await expect(task(page, 'Baño')).toBeVisible()
  })

  test('si ya hay otra tarea con su nombre, no se puede deshacer la cancelación: lo dice', async ({ page }) => {
    await signIn(page, uniqueEmail())
    const form = await openCancelForm(page, 'Baño')
    await form.getByRole('button', { name: 'Cancelar tarea' }).click()
    await expect(task(page, 'Baño')).toHaveCount(0)
    await page.getByRole('button', { name: 'Añadir tarea' }).click()
    const newTask = newTaskForm(page)
    await newTask.getByLabel('Nombre', { exact: true }).fill('Baño')
    await newTask.getByLabel('Puntual').check()
    await newTask.getByRole('button', { name: 'Guardar' }).click()
    await expect(task(page, 'Baño')).toBeVisible()

    await page.getByRole('button', { name: 'Histórico' }).click()
    await page.getByRole('button', { name: 'Deshacer la cancelación de Baño' }).click()
    // El aviso, bajo el título del histórico, donde queda el foco.
    await expect(page.getByRole('alert')).toHaveText('Ya tienes una tarea con ese nombre.')
    await expect(page.getByRole('heading', { name: 'Histórico' })).toBeFocused()
    // La cancelación sigue ahí.
    await expect(page.getByRole('button', { name: 'Deshacer la cancelación de Baño' })).toBeVisible()
  })

  test('si falla el guardado, la app lo dice y la tarea sigue', async ({ page }) => {
    await signIn(page, uniqueEmail())
    await page.route('**/rest/v1/rpc/cancel_task*', (route) => route.abort('internetdisconnected'))
    const form = await openCancelForm(page, 'Baño')
    await form.getByRole('button', { name: 'Cancelar tarea' }).click()

    await expect(form.getByRole('alert')).toHaveText('No se ha podido guardar. Revisa la conexión e inténtalo de nuevo.')
    await expect(task(page, 'Baño')).toBeVisible()
  })

  test.describe('en inglés', () => {
    test.use({ locale: 'en-US' })

    test('el menú, la confirmación y los botones salen en inglés', async ({ page }) => {
      await signInInEnglish(page, uniqueEmail())
      const card = taskInEnglish(page, 'Bathroom')
      await openTaskActions(card)
      await expect(card.getByRole('button', { name: 'Cancel Bathroom', exact: true })).toHaveText('Cancel task')
      await card.getByRole('button', { name: 'Cancel Bathroom', exact: true }).click()
      const form = page.getByRole('form', { name: 'Cancel Bathroom' })
      await expect(form).toContainText('Cancel “Bathroom”? It will no longer show in What’s due.')
      await form.getByRole('button', { name: 'Cancel task' }).click()
      await expect(taskInEnglish(page, 'Bathroom')).toHaveCount(0)
    })
  })
})
