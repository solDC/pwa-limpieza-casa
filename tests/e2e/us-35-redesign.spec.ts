import { expect, test } from '@playwright/test'
import { openSettings, openTaskActions, signIn, task, taskActions } from './helpers/app'
import { uniqueEmail } from './helpers/mailbox'

// US-35 · Rediseño de la interfaz («Hogar tranquilo», #108): lo que no es de ninguna otra
// historia. Que no se desborde a 320 px, y que los paneles flotantes (Ajustes y el menú de
// cada tarea) se cierren como se espera y no pierdan el foco.

test('acceso y ajustes en ambos idiomas, sin desbordamiento a 320 px', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 650 })
  await page.goto('/')
  await expect(page.getByRole('heading', { name: 'Te damos la bienvenida' })).toBeVisible()
  await expect(page.getByText('Tu casa, a tu ritmo.')).toBeVisible()
  await expect(page.getByText('Acceso sin contraseña')).toBeVisible()
  await page.getByRole('button', { name: 'English' }).click()
  await expect(page.getByRole('heading', { name: 'Welcome' })).toBeVisible()
  await expect(page.getByText('Your home, at your pace.')).toBeVisible()
  await expect(page.getByText('Password-free sign-in')).toBeVisible()
  await page.getByRole('button', { name: 'Español' }).click()

  await signIn(page, uniqueEmail())
  await page.getByRole('button', { name: 'Ajustes' }).click()
  await page.getByRole('button', { name: 'English' }).click()
  await expect(page.getByRole('button', { name: 'Settings' })).toHaveAttribute('aria-expanded', 'true')
  await expect(page.getByRole('button', { name: 'Sign out' })).toBeVisible()
  await page.getByRole('button', { name: 'Settings' }).click()
  await page.getByRole('button', { name: 'History' }).click()
  await expect(page.getByText('Last 4 weeks')).toBeVisible()
  await expect(page.getByRole('button', { name: 'What’s due' })).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320)
})

test('el menú de tarea flota, se cierra fuera y devuelve el foco con Escape', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 650 })
  await signIn(page, uniqueEmail())
  const card = task(page, 'Superficies')
  const actions = taskActions(card)
  const move = card.getByRole('button', { name: 'Mover a otro finde: Superficies' })
  const parts = card.getByRole('button', { name: 'Partes' })
  await expect(parts).toHaveAttribute('aria-expanded', 'false')
  await expect(card.getByRole('list', { name: 'Partes' })).toBeHidden()

  const height = (await card.boundingBox())!.height
  await openTaskActions(card)
  await expect(move).toBeVisible()
  expect((await card.boundingBox())!.height).toBe(height)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320)

  await move.focus()
  await page.keyboard.press('Escape')
  await expect(move).toBeHidden()
  await expect(actions).toBeFocused()
  await openTaskActions(card)
  await card.getByRole('heading', { name: 'Superficies' }).click()
  await expect(move).toBeHidden()

  await parts.click()
  await expect(card.getByRole('list', { name: 'Partes' })).toBeVisible()
})

test('Ajustes se cierra con Escape, al tocar fuera y al salir con Tab, y el foco vuelve al engranaje', async ({ page }) => {
  await signIn(page, uniqueEmail())
  const settings = page.getByRole('button', { name: 'Ajustes' })
  const signOut = page.getByRole('button', { name: 'Cerrar sesión' })

  await openSettings(page)
  await signOut.focus()
  await page.keyboard.press('Escape')
  await expect(signOut).toBeHidden()
  await expect(settings).toBeFocused()

  // Al tocar fuera: en el título de la última tarea (en el móvil, el panel tapa las primeras).
  await openSettings(page)
  await page.getByRole('list', { name: 'Tus tareas' }).getByRole('heading', { level: 3 }).last().click()
  await expect(signOut).toBeHidden()

  await openSettings(page)
  await signOut.focus()
  await page.keyboard.press('Tab')
  await expect(signOut).toBeHidden()
})

test('el menú de una tarea se cierra al salir de él con Tab: no quedan dos abiertos', async ({ page }) => {
  await signIn(page, uniqueEmail())
  const surfaces = task(page, 'Superficies')
  await openTaskActions(surfaces)
  const move = surfaces.getByRole('button', { name: 'Mover a otro finde: Superficies' })
  await move.focus()
  // Tab por las opciones del menú hasta salir de él.
  for (let i = 0; i < 6 && (await move.isVisible()); i++) await page.keyboard.press('Tab')
  await expect(move).toBeHidden()
  await expect(taskActions(surfaces)).toHaveAttribute('aria-expanded', 'false')
})

test('en el escritorio, el menú de la última tarea se ve entero sin desplazar la página: si no cabe abajo, se abre hacia arriba', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await signIn(page, uniqueEmail())
  const cards = page.getByRole('list', { name: 'Tus tareas' }).getByRole('listitem')
  const last = cards.filter({ has: page.getByRole('heading', { level: 3 }) }).last()
  await last.scrollIntoViewIfNeeded()
  await openTaskActions(last)
  const options = last.locator('.action-menu').getByRole('button')
  await expect(options).toHaveCount(5)
  for (const option of await options.all()) await expect(option).toBeInViewport({ ratio: 1 })
})
