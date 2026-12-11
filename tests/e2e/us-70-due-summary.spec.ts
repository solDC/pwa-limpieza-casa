import { expect, test, type Page } from '@playwright/test'
import { addDays } from '../../src/domain/dates'
import {
  newTaskForm,
  openTaskActions,
  returnToApp,
  signIn,
  signInInEnglish,
  task,
  todayInMadrid,
  undoFromHistory,
} from './helpers/app'
import { cancelTask, completeOneOffTask, setAllTasksCreatedOn, setTaskCreatedOn, setTaskDueOn } from './helpers/database'
import { uniqueEmail } from './helpers/mailbox'

// US-70 · Cuántas tareas van con retraso, tocan hoy y más adelante (#152)
//
// Necesitan Supabase en local (npx supabase start): usan su buzón de pruebas y preparan
// en la base de datos tareas creadas hace días (helpers/database.ts).
//
// Donde no se marca nada, el reloj del navegador se fija en días pasados, como en la US-64.
// Donde se marca, «hoy» es el de verdad, y las dos tareas de fin de semana se cancelan para
// que la cuenta no dependa del día de la semana. Todos los casos (el finde, las puntuales sin
// fecha, las ya hechas), en tests/unit/domain/agenda.test.ts.

// Los colores de los números (src/styles.css): ámbar, verde y gris.
const AMBER = 'rgb(110, 84, 0)'
const GREEN = 'rgb(73, 104, 79)'
const GREY = 'rgb(107, 103, 96)'

const summary = (page: Page) => page.locator('.due-summary')

/** Entra ese día con las tareas por defecto creadas el 1 oct 2026. */
async function signInOn(page: Page, day: string, english = false): Promise<string> {
  const email = uniqueEmail()
  await page.clock.setFixedTime(new Date(`${day}T12:00:00+01:00`))
  if (english) await signInInEnglish(page, email)
  else await signIn(page, email)
  await setAllTasksCreatedOn(email, '2026-10-01')
  return email
}

/**
 * Entra hoy con las tareas creadas hace 30 días y sin las dos de fin de semana: «Baño» y
 * «Cristales y espejos» van con retraso; «Cepillar suelo» y «Limpiar juntas», sin fecha.
 */
async function signInToday(page: Page): Promise<string> {
  const email = uniqueEmail()
  await signIn(page, email)
  await setAllTasksCreatedOn(email, addDays(todayInMadrid(), -30))
  await cancelTask(email, 'Superficies')
  await cancelTask(email, 'Aspirar cosas de Cati')
  await page.reload()
  await expect(summary(page)).toHaveText('2 retrasadas, 0 hoy, 2 futuras')
  return email
}

test.describe('US-70 · Cuántas tareas van con retraso, tocan hoy y más adelante', () => {
  test('entre la cabecera y las pestañas sale una línea sin fondo ni borde, con las retrasadas en ámbar, las de hoy en verde y las futuras en gris', async ({
    page,
  }) => {
    const email = await signInOn(page, '2026-10-28')
    await setTaskCreatedOn(email, 'Cristales y espejos', '2026-10-28')
    await page.reload()

    const line = summary(page)
    await expect(line).toHaveText('2 retrasadas, 1 hoy, 3 futuras')
    await expect(line).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
    await expect(line).toHaveCSS('border-style', 'none')
    await expect(line).toHaveCSS('color', GREY)
    await expect(line.locator('.due-summary-overdue')).toHaveCSS('color', AMBER)
    await expect(line.locator('.due-summary-today')).toHaveCSS('color', GREEN)
    await expect(line.locator('.due-summary-later')).toHaveCSS('color', GREY)

    const header = (await page.locator('.home-topbar').boundingBox())!
    const box = (await line.boundingBox())!
    const tabs = (await page.locator('.home-tabs').boundingBox())!
    expect(box.y).toBeGreaterThanOrEqual(header.y + header.height)
    expect(box.y + box.height).toBeLessThanOrEqual(tabs.y)

    // Repartido a lo ancho, en una línea: retrasadas a la izquierda, hoy en el centro y
    // futuras a la derecha, un poco metido hacia dentro; sin «·».
    await expect(line).not.toContainText('·')
    const [overdue, today, later] = await Promise.all(
      ['.due-summary-overdue', '.due-summary-today', '.due-summary-later'].map(
        async (number) => (await line.locator(number).locator('..').boundingBox())!,
      ),
    )
    expect(overdue.x).toBeGreaterThan(box.x)
    expect(overdue.x).toBeLessThan(box.x + 16)
    expect(Math.abs(today.x + today.width / 2 - (box.x + box.width / 2))).toBeLessThan(4)
    expect(later.x + later.width).toBeLessThan(box.x + box.width)
    expect(later.x + later.width).toBeGreaterThan(box.x + box.width - 16)
    expect(today.y).toBe(overdue.y)
    expect(later.y).toBe(overdue.y)
  })

  test('el texto concuerda con el número, y las canceladas no cuentan', async ({ page }) => {
    const email = await signInOn(page, '2026-10-28')
    await setTaskCreatedOn(email, 'Cristales y espejos', '2026-10-28')
    await setTaskCreatedOn(email, 'Superficies', '2026-10-28')
    await cancelTask(email, 'Cepillar suelo')
    await cancelTask(email, 'Limpiar juntas')
    await cancelTask(email, 'Aspirar cosas de Cati')
    await page.reload()

    await expect(summary(page)).toHaveText('1 retrasada, 1 hoy, 1 futura')
  })

  test('se ve en las dos pestañas, «Qué toca» y «Histórico»', async ({ page }) => {
    await signInOn(page, '2026-10-28')
    await page.reload()
    await expect(summary(page)).toHaveText('3 retrasadas, 0 hoy, 3 futuras')

    await page.getByRole('button', { name: 'Histórico' }).click()
    await expect(page.getByRole('region', { name: 'Histórico' })).toBeVisible()
    await expect(summary(page)).toHaveText('3 retrasadas, 0 hoy, 3 futuras')
  })

  test('cuenta las tareas, no sus partes; las de fin de semana tocan hoy el sábado y el domingo, y las puntuales sin fecha son futuras', async ({
    page,
  }) => {
    // «Superficies», con tres partes, cuenta una vez; «Cepillar suelo» y «Limpiar juntas»
    // (sin fecha) y «Aspirar cosas de Cati» (el finde del 5 dic), como futuras.
    const email = await signInOn(page, '2026-10-31')
    await page.reload()
    await expect(task(page, 'Superficies')).toContainText('Toca este finde')
    await expect(summary(page)).toHaveText('2 retrasadas, 1 hoy, 3 futuras')

    await page.clock.setFixedTime(new Date('2026-11-01T12:00:00+01:00'))
    await page.reload()
    await expect(summary(page)).toHaveText('2 retrasadas, 1 hoy, 3 futuras')

    // Una puntual ya hecha sale de la lista y deja de contar.
    await completeOneOffTask(email, 'Cepillar suelo')
    await page.reload()
    await expect(summary(page)).toHaveText('2 retrasadas, 1 hoy, 2 futuras')
  })

  test('se pone al día al marcar o deshacer una tarea, al añadirla, cancelarla o cambiarla', async ({ page }) => {
    await signInToday(page)

    // Una hecha cuenta como futura, por su vuelta siguiente.
    await task(page, 'Baño').getByRole('button', { name: 'Marcar Baño como hecha' }).click()
    await expect(summary(page)).toHaveText('1 retrasada, 0 hoy, 3 futuras')
    await page.getByRole('button', { name: 'Histórico' }).click()
    await undoFromHistory(page, 'Baño', 'No la hice')
    await expect(summary(page)).toHaveText('2 retrasadas, 0 hoy, 2 futuras')
    await page.getByRole('button', { name: 'Qué toca' }).click()

    await page.getByRole('button', { name: 'Añadir tarea' }).click()
    const form = newTaskForm(page)
    await form.getByLabel('Nombre').fill('Limpiar el horno')
    await form.getByLabel('Puntual').check()
    await form.getByLabel('Fecha (opcional)').fill(todayInMadrid())
    await form.getByRole('button', { name: 'Guardar tarea' }).click()
    await expect(summary(page)).toHaveText('2 retrasadas, 1 hoy, 2 futuras')

    await openTaskActions(task(page, 'Limpiar el horno'))
    await page.getByRole('button', { name: 'Cancelar tarea: Limpiar el horno' }).click()
    await page.getByRole('form', { name: 'Cancelar Limpiar el horno' }).getByRole('button', { name: 'Cancelar tarea' }).click()
    await expect(summary(page)).toHaveText('2 retrasadas, 0 hoy, 2 futuras')

    await openTaskActions(task(page, 'Cepillar suelo'))
    await task(page, 'Cepillar suelo').getByRole('button', { name: 'Poner fecha a Cepillar suelo' }).click()
    const dueOnForm = page.getByRole('form', { name: 'Fecha de Cepillar suelo' })
    await dueOnForm.getByLabel('Fecha').fill(todayInMadrid())
    await dueOnForm.getByRole('button', { name: 'Guardar' }).click()
    await expect(summary(page)).toHaveText('2 retrasadas, 1 hoy, 1 futura')
  })

  test('se pone al día al cambiar de día con la app abierta', async ({ page }) => {
    // El navegador cree que es ayer; la base de datos, que es hoy.
    const today = todayInMadrid()
    await page.clock.setFixedTime(new Date(`${addDays(today, -1)}T12:00:00Z`))
    const email = await signInToday(page)
    await setTaskDueOn(email, 'Cepillar suelo', today)
    await page.reload()
    await expect(summary(page)).toHaveText('2 retrasadas, 0 hoy, 2 futuras')

    // Al día siguiente, vuelve a la app.
    await page.clock.setFixedTime(new Date(`${today}T12:00:00Z`))
    await returnToApp(page)
    await expect(summary(page)).toHaveText('2 retrasadas, 1 hoy, 1 futura')
  })

  test('no sale mientras carga la lista ni si no se ha podido cargar', async ({ page }) => {
    await signInOn(page, '2026-10-28')

    // Mientras carga, no sale.
    let answer = () => {}
    const waiting = new Promise<void>((resolve) => (answer = resolve))
    await page.route('**/rest/v1/tasks*', async (route) => {
      await waiting
      await route.continue()
    })
    await page.reload()
    await expect(page.getByText('Cargando tus tareas…')).toBeVisible()
    await expect(summary(page)).toHaveCount(0)
    answer()
    await expect(summary(page)).toHaveText('3 retrasadas, 0 hoy, 3 futuras')
    await page.unroute('**/rest/v1/tasks*')

    // Si no se ha podido cargar, tampoco.
    await page.route('**/rest/v1/tasks*', (route) => route.abort())
    await page.reload()
    await expect(page.getByRole('button', { name: 'Volver a intentar' })).toBeVisible({ timeout: 20_000 })
    await expect(summary(page)).toHaveCount(0)

    await page.unroute('**/rest/v1/tasks*')
    await page.getByRole('button', { name: 'Volver a intentar' }).click()
    await expect(summary(page)).toHaveText('3 retrasadas, 0 hoy, 3 futuras')
  })

  test.describe('en inglés', () => {
    test.use({ locale: 'en-US' })

    test('sale en el idioma elegido', async ({ page }) => {
      const email = await signInOn(page, '2026-10-28', true)
      await setTaskCreatedOn(email, 'Cristales y espejos', '2026-10-28')
      await page.reload()
      await expect(summary(page)).toHaveText('2 overdue, 1 today, 3 upcoming')

      await cancelTask(email, 'Baño')
      await cancelTask(email, 'Superficies')
      await cancelTask(email, 'Cepillar suelo')
      await cancelTask(email, 'Limpiar juntas')
      await page.reload()
      await expect(summary(page)).toHaveText('0 overdue, 1 today, 1 upcoming')
    })
  })
})
