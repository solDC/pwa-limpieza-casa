import { expect, test, type Page } from '@playwright/test'
import { historyAction, newTaskForm, openTaskActions, signIn, task, taskActions } from './helpers/app'
import { uniqueEmail } from './helpers/mailbox'
import { openHistory } from './helpers/history'

// US-56 · Volver con el botón atrás (#106)
//
// Necesitan Supabase en local (npx supabase start): usan su buzón de pruebas.
// El botón atrás de Android hace lo mismo que el del navegador: page.goBack().

const dueTab = (page: Page) => page.getByRole('button', { name: 'Qué toca' })
const historyTab = (page: Page) => page.getByRole('button', { name: 'Histórico' })
const settingsButton = (page: Page) => page.getByRole('button', { name: 'Ajustes' })

/** Atrás, y espera a que el navegador lo haya hecho. */
async function back(page: Page) {
  await page.goBack({ waitUntil: 'commit' })
}

/** Entra con el enlace del email, como en las demás pruebas. */
async function signInAndOpen(page: Page) {
  await signIn(page, uniqueEmail())
}

/** Marca la página de ahora: si atrás sale de ella, la marca desaparece. */
async function markPage(page: Page) {
  await page.evaluate(() => {
    ;(window as Window & { us56?: boolean }).us56 = true
  })
}

async function stillOnPage(page: Page) {
  return page.evaluate(() => (window as Window & { us56?: boolean }).us56 === true)
}

test.describe('US-56 · Volver con el botón atrás', () => {
  test('desde el histórico, atrás vuelve a «Qué toca», como su pestaña', async ({ page }) => {
    await signInAndOpen(page)
    await markPage(page)
    await openHistory(page)
    await expect(historyTab(page)).toHaveAttribute('aria-current', 'page')

    await back(page)

    await expect(dueTab(page)).toHaveAttribute('aria-current', 'page')
    await expect(task(page, 'Baño')).toBeVisible()
    await expect(page.getByRole('heading', { level: 2, name: 'Histórico' })).toHaveCount(0)
    expect(await stillOnPage(page)).toBe(true)
  })

  test('al volver con atrás, «Qué toca» conserva lo que se escribía y la posición de la lista', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 645 })
    await signInAndOpen(page)
    // Con la lista ya cargada: al cargar, el resumen de arriba (US-70) mueve las pestañas.
    await expect(task(page, 'Baño')).toBeVisible()
    await page.getByRole('button', { name: 'Añadir tarea' }).click()
    const form = newTaskForm(page)
    await form.getByLabel('Puntual').check()
    const name = form.getByLabel('Nombre', { exact: true })
    await name.fill('Limpiar el horno')
    await page.evaluate(() => window.scrollTo(0, 180))
    const previous = await page.evaluate(() => window.scrollY)
    expect(previous).toBeGreaterThan(0)

    await openHistory(page)
    await back(page)

    await expect(dueTab(page)).toHaveAttribute('aria-current', 'page')
    await expect(name).toHaveValue('Limpiar el horno')
    await expect(name).toBeFocused()
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(previous)
  })

  test('en «Qué toca», atrás sale de la página, también después de ir y volver al histórico', async ({ page }) => {
    await signInAndOpen(page)
    await markPage(page)
    // Con la pestaña y con atrás: ninguna de las dos deja pasos de más.
    await openHistory(page)
    await dueTab(page).click()
    await openHistory(page)
    await dueTab(page).click()
    await openHistory(page)
    await back(page)
    await expect(dueTab(page)).toHaveAttribute('aria-current', 'page')

    await back(page)

    await expect.poll(() => stillOnPage(page).catch(() => false)).toBe(false)
  })

  test('con Ajustes abierto, atrás lo cierra, sin cambiar de pestaña ni salir', async ({ page }) => {
    await signInAndOpen(page)
    await markPage(page)
    await openHistory(page)
    await settingsButton(page).click()
    await expect(settingsButton(page)).toHaveAttribute('aria-expanded', 'true')

    await back(page)

    await expect(settingsButton(page)).toHaveAttribute('aria-expanded', 'false')
    await expect(historyTab(page)).toHaveAttribute('aria-current', 'page')
    // El siguiente atrás vuelve a «Qué toca», y el otro sale de la página.
    await back(page)
    await expect(dueTab(page)).toHaveAttribute('aria-current', 'page')
    expect(await stillOnPage(page)).toBe(true)
    await back(page)
    await expect.poll(() => stillOnPage(page).catch(() => false)).toBe(false)
  })

  test('con Ajustes abierto en «Qué toca», atrás lo cierra sin salir, y el siguiente sale', async ({ page }) => {
    await signInAndOpen(page)
    await markPage(page)
    await settingsButton(page).click()
    await expect(settingsButton(page)).toHaveAttribute('aria-expanded', 'true')

    await back(page)

    await expect(settingsButton(page)).toHaveAttribute('aria-expanded', 'false')
    await expect(dueTab(page)).toHaveAttribute('aria-current', 'page')
    expect(await stillOnPage(page)).toBe(true)
    await back(page)
    await expect.poll(() => stillOnPage(page).catch(() => false)).toBe(false)
  })

  test('Ajustes cerrado de otra forma no deja un atrás de más', async ({ page }) => {
    await signInAndOpen(page)
    await markPage(page)
    await settingsButton(page).click()
    await settingsButton(page).click()
    await settingsButton(page).click()
    await expect(settingsButton(page)).toHaveAttribute('aria-expanded', 'true')
    await page.keyboard.press('Escape')
    await expect(settingsButton(page)).toHaveAttribute('aria-expanded', 'false')

    await back(page)

    await expect.poll(() => stillOnPage(page).catch(() => false)).toBe(false)
  })

  test('con el menú de tres puntos de una tarea abierto, en «Qué toca», atrás lo cierra', async ({ page }) => {
    await signInAndOpen(page)
    await markPage(page)
    await openTaskActions(task(page, 'Baño'))
    await expect(taskActions(task(page, 'Baño'))).toHaveAttribute('aria-expanded', 'true')

    await back(page)

    await expect(taskActions(task(page, 'Baño'))).toHaveAttribute('aria-expanded', 'false')
    await expect(dueTab(page)).toHaveAttribute('aria-current', 'page')
    expect(await stillOnPage(page)).toBe(true)
  })

  test('elegir una opción del menú no deja un atrás de más: con su formulario abierto, atrás sale de la página', async ({ page }) => {
    await signInAndOpen(page)
    await markPage(page)
    await openTaskActions(task(page, 'Baño'))
    await task(page, 'Baño').getByRole('button', { name: 'Cambiar nombre de Baño' }).click()
    await page.getByRole('form', { name: 'Nombre de Baño' }).getByLabel('Nombre de la tarea').fill('Baño grande')

    await back(page)

    await expect.poll(() => stillOnPage(page).catch(() => false)).toBe(false)
  })

  test('con la confirmación de «No la hice» abierta en el histórico (US-73), atrás vuelve a «Qué toca» sin deshacer nada', async ({
    page,
  }) => {
    await signInAndOpen(page)
    await markPage(page)
    await task(page, 'Baño').getByRole('button', { name: 'Marcar Baño como hecha' }).click()
    await expect(task(page, 'Baño')).toContainText('· En 3 días')
    await openHistory(page)
    await historyAction(page, 'Baño').click()
    await expect(page.getByRole('form').getByRole('button', { name: 'Deshacer', exact: true })).toBeVisible()

    // La confirmación no es una capa (como los formularios de «Qué toca»): atrás sale del histórico.
    await back(page)
    await expect(dueTab(page)).toHaveAttribute('aria-current', 'page')
    await expect(task(page, 'Baño')).toContainText('· En 3 días')
    expect(await stillOnPage(page)).toBe(true)
  })

  test('al abrir un menú con otro abierto, el nuevo se queda abierto', async ({ page }) => {
    await signInAndOpen(page)
    for (let i = 0; i < 5; i++) {
      await openTaskActions(task(page, 'Baño'))
      await taskActions(task(page, 'Superficies')).click()
      await expect(taskActions(task(page, 'Superficies'))).toHaveAttribute('aria-expanded', 'true')
      await page.waitForTimeout(100)
      await expect(taskActions(task(page, 'Superficies'))).toHaveAttribute('aria-expanded', 'true')
      await expect(taskActions(task(page, 'Baño'))).toHaveAttribute('aria-expanded', 'false')
      await page.keyboard.press('Escape')
    }
  })

  test('tras recargar con el histórico abierto, se ve «Qué toca» y atrás sale de la página', async ({ page }) => {
    await signInAndOpen(page)
    await openHistory(page)
    await settingsButton(page).click()
    await page.reload()
    await expect(dueTab(page)).toHaveAttribute('aria-current', 'page')
    await expect(task(page, 'Baño')).toBeVisible()
    await markPage(page)

    await back(page)

    await expect.poll(() => stillOnPage(page).catch(() => false)).toBe(false)
  })

  test('recién entrado con el enlace del email, atrás en «Qué toca» sale de la página, y la dirección no guarda la sesión', async ({ page }) => {
    await signInAndOpen(page)
    await expect(page).not.toHaveURL(/access_token/)
    await markPage(page)

    await back(page)

    await expect.poll(() => stillOnPage(page).catch(() => false)).toBe(false)
  })
})
