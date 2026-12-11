import { expect, test, type Locator, type Page } from '@playwright/test'
import { addDays, formatShortDate } from '../../src/domain/dates'
import {
  markPart,
  openTaskParts,
  partsToggle,
  signIn,
  signInInEnglish,
  signInWithSurfaces,
  task,
  taskInEnglish,
  taskParts,
  todayInMadrid,
  undoPart,
} from './helpers/app'
import { setAllTasksCreatedOn } from './helpers/database'
import { dueOn } from './helpers/due'
import { uniqueEmail } from './helpers/mailbox'

// US-65 · Marcar y deshacer con un círculo (#142)
//
// Necesitan Supabase en local (npx supabase start): usan su buzón de pruebas. Las tareas se
// crean hace un mes, para que la vuelta de fin de semana de Superficies esté en curso (se
// pueden marcar sus partes) cualquier día de la semana.

// El verde del círculo de una parte hecha y el del día en que se hizo (como la barra de progreso
// y el de la app).
const GREEN = 'rgb(94, 127, 100)'
const ACCENT = 'rgb(73, 104, 79)'

function part(page: Page, name: string) {
  return taskParts(task(page, 'Superficies')).filter({ hasText: name })
}

/** «Mié 2 dic»: el día en que se hizo, con mayúscula. */
function capitalizedShortDate(date: string, language: 'es' | 'en' = 'es') {
  const text = formatShortDate(date, language)
  return text.charAt(0).toUpperCase() + text.slice(1)
}

/** Un círculo vacío: sin texto, con el borde verde y sin relleno. */
async function expectEmptyCircle(circle: Locator) {
  await expect(circle).toHaveClass(/\bcheck-circle\b/)
  await expect(circle).not.toHaveClass(/\bcheck-circle-done\b/)
  await expect(circle).toHaveText('')
  await expect(circle.locator('svg')).toHaveCount(0)
  const box = await circle.locator('.check-circle-mark').boundingBox()
  expect(box?.width).toBeGreaterThanOrEqual(24)
  expect(Math.abs((box?.width ?? 0) - (box?.height ?? 0))).toBeLessThan(1)
  // Se puede pulsar con el dedo: al menos 44 × 44 px.
  const target = await circle.boundingBox()
  expect(target?.width).toBeGreaterThanOrEqual(44)
  expect(target?.height).toBeGreaterThanOrEqual(44)
}

/** Retiene las peticiones a esa dirección hasta que se llama a la función que devuelve. */
async function holdRequests(page: Page, url: string) {
  let release = () => {}
  const released = new Promise<void>((resolve) => {
    release = resolve
  })
  await page.route(url, async (route) => {
    await released
    await route.continue()
  })
  return release
}

test.describe('US-65 · Marcar y deshacer con un círculo', () => {
  test('una tarea sin partes que se puede marcar tiene un círculo vacío en lugar de «Marcar», y al pulsarlo se marca hoy', async ({
    page,
  }) => {
    await signIn(page, uniqueEmail())
    const card = task(page, 'Cristales y espejos')
    await expect(card).toContainText('Toca hoy')
    const circle = card.getByRole('button', { name: 'Marcar Cristales y espejos como hecha' })
    await expectEmptyCircle(circle)
    await expect(card.getByRole('button', { name: 'Marcar', exact: true })).toHaveCount(0)

    await circle.click()
    const next = dueOn(addDays(todayInMadrid(), 30))
    await expect(card).toContainText(next)
    await page.reload()
    await expect(card).toContainText(next)
  })

  test('cada parte por hacer tiene un círculo vacío, y cada parte hecha, un círculo verde con ✓, el nombre atenuado y debajo el día', async ({
    page,
  }) => {
    await signInWithSurfaces(page)
    for (const name of ['Cocina', 'Salón', 'Dormitorio']) await expectEmptyCircle(markPart(page, 'Superficies', name))
    await expect(task(page, 'Superficies').getByRole('button', { name: 'Marcar', exact: true })).toHaveCount(0)

    await markPart(page, 'Superficies', 'Cocina').click()

    const done = undoPart(page, 'Superficies', 'Cocina')
    await expect(done).toHaveClass(/\bcheck-circle-done\b/)
    await expect(done.locator('svg')).toBeVisible()
    await expect(done.locator('.check-circle-mark')).toHaveCSS('background-color', GREEN)
    // Ya no hay botón de texto «Deshacer».
    await expect(task(page, 'Superficies').getByRole('button', { name: 'Deshacer', exact: true })).toHaveCount(0)
    await expect(part(page, 'Cocina')).not.toContainText('Deshacer')

    // El nombre, atenuado; la parte por hacer, no.
    const doneName = part(page, 'Cocina').getByText('Cocina', { exact: true })
    const pendingName = part(page, 'Salón').getByText('Salón', { exact: true })
    expect(await doneName.evaluate((element) => getComputedStyle(element).color)).not.toBe(
      await pendingName.evaluate((element) => getComputedStyle(element).color),
    )

    // Debajo del nombre, el día en que se hizo, en verde y con mayúscula («Mié 2 dic»); el lector
    // de pantalla lee «Hecha el mié 2 dic».
    const day = part(page, 'Cocina').getByText(capitalizedShortDate(todayInMadrid()))
    await expect(day).toBeVisible()
    await expect(part(page, 'Cocina').locator('.part-done-on')).toHaveCSS('color', ACCENT)
    const nameBox = (await doneName.boundingBox())!
    const dayBox = (await day.boundingBox())!
    expect(dayBox.y).toBeGreaterThanOrEqual(nameBox.y + nameBox.height - 1)
    // Justo debajo, sin hueco entre las dos líneas.
    expect(dayBox.y - (nameBox.y + nameBox.height)).toBeLessThan(4)
    expect(Math.abs(dayBox.x - nameBox.x)).toBeLessThan(2)
    await expect(part(page, 'Cocina')).toHaveText(new RegExp(`^Cocina 50 %\\s*Hecha el ${capitalizedShortDate(todayInMadrid())}$`))
  })

  test('en cada parte, el peso va a la derecha, separado del nombre, y el círculo después, a la derecha del todo', async ({ page }) => {
    await signInWithSurfaces(page)
    await markPart(page, 'Superficies', 'Cocina').click()
    await expect(undoPart(page, 'Superficies', 'Cocina')).toBeVisible()

    const parts = taskParts(task(page, 'Superficies'))
    const listBox = (await parts.first().boundingBox())!
    for (const [name, weight, circle] of [
      ['Cocina', '50 %', undoPart(page, 'Superficies', 'Cocina')],
      ['Salón', '25 %', markPart(page, 'Superficies', 'Salón')],
    ] as const) {
      const nameBox = (await part(page, name).getByText(name, { exact: true }).boundingBox())!
      const weightBox = (await part(page, name).getByText(weight, { exact: true }).boundingBox())!
      const circleBox = (await circle.boundingBox())!
      // El peso, separado del nombre (no justo detrás) y antes del círculo.
      expect(weightBox.x).toBeGreaterThan(nameBox.x + nameBox.width + 40)
      expect(weightBox.x + weightBox.width).toBeLessThanOrEqual(circleBox.x + 8)
      // El círculo, a la derecha del todo de la parte.
      expect(circleBox.x + circleBox.width).toBeGreaterThan(listBox.x + listBox.width - 12)
    }
    // Los pesos, alineados unos con otros.
    const kitchenWeight = (await part(page, 'Cocina').getByText('50 %', { exact: true }).boundingBox())!
    const livingWeight = (await part(page, 'Salón').getByText('25 %', { exact: true }).boundingBox())!
    expect(Math.abs(kitchenWeight.x + kitchenWeight.width - (livingWeight.x + livingWeight.width))).toBeLessThan(1)
  })

  test('«Marcar todo como hecho» es un texto verde centrado, con un doble ✓, debajo de una línea', async ({ page }) => {
    await signInWithSurfaces(page)
    const markAll = task(page, 'Superficies').getByRole('button', { name: 'Marcar todo como hecho' })
    await expect(markAll).toHaveText('Marcar todo como hecho')
    await expect(markAll).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
    await expect(markAll).toHaveCSS('color', ACCENT)
    await expect(markAll).toHaveCSS('border-top-style', 'solid')
    await expect(markAll.locator('svg')).toBeVisible()
    const buttonBox = (await markAll.boundingBox())!
    const textWidth = await markAll.evaluate((element) => {
      const range = document.createRange()
      range.selectNodeContents(element)
      const box = range.getBoundingClientRect()
      return { left: box.left, right: box.right }
    })
    // Centrado: el mismo espacio a cada lado.
    expect(Math.abs(textWidth.left - buttonBox.x - (buttonBox.x + buttonBox.width - textWidth.right))).toBeLessThan(2)

    // Sigue marcando todas las partes que faltan, con «Guardando…» mientras.
    const release = await holdRequests(page, '**/rest/v1/task_part_completions*')
    await markAll.click()
    // Mientras, su nombre es «Guardando…».
    await expect(task(page, 'Superficies').getByRole('button', { name: 'Guardando…' })).toBeVisible()
    release()
    await expect(markAll).toHaveCount(0)
  })

  test('al pulsar el círculo de una parte hecha, se deshace', async ({ page }) => {
    await signInWithSurfaces(page)
    const surfaces = task(page, 'Superficies')
    await markPart(page, 'Superficies', 'Cocina').click()
    await expect(partsToggle(surfaces)).toHaveAccessibleName(/ · 50 %$/)

    await undoPart(page, 'Superficies', 'Cocina').click()

    await expect(partsToggle(surfaces)).toHaveAccessibleName(/ · 0 %$/)
    await expectEmptyCircle(markPart(page, 'Superficies', 'Cocina'))
    // El foco no se pierde: se queda en su círculo, ahora vacío.
    await expect(markPart(page, 'Superficies', 'Cocina')).toBeFocused()
    await page.reload()
    await openTaskParts(surfaces)
    await expect(markPart(page, 'Superficies', 'Cocina')).toBeVisible()
  })

  test('mientras se guarda, el círculo muestra una animación de carga y el lector de pantalla dice «Marcando…» o «Deshaciendo…»', async ({
    page,
  }) => {
    await signInWithSurfaces(page)
    const surfaces = task(page, 'Superficies')
    const status = surfaces.getByRole('status')

    let release = await holdRequests(page, '**/rest/v1/task_part_completions*')
    await markPart(page, 'Superficies', 'Cocina').click()
    await expect(markPart(page, 'Superficies', 'Cocina')).toHaveAttribute('aria-busy', 'true')
    await expect(markPart(page, 'Superficies', 'Cocina').locator('.check-circle-spinner')).toBeVisible()
    await expect(status).toHaveText('Marcando…')
    // Ya no sale «Guardando…».
    await expect(surfaces).not.toContainText('Guardando…')
    release()
    await expect(undoPart(page, 'Superficies', 'Cocina')).toBeVisible()
    await expect(undoPart(page, 'Superficies', 'Cocina')).not.toHaveAttribute('aria-busy', 'true')
    // Después, lo que ha cambiado (US-61).
    await expect(status).toHaveText('Llevas 50 %')
    await page.unrouteAll({ behavior: 'wait' })

    release = await holdRequests(page, '**/rest/v1/rpc/undo_part_completion*')
    await undoPart(page, 'Superficies', 'Cocina').click()
    await expect(undoPart(page, 'Superficies', 'Cocina')).toHaveAttribute('aria-busy', 'true')
    await expect(undoPart(page, 'Superficies', 'Cocina').locator('.check-circle-spinner')).toBeVisible()
    await expect(status).toHaveText('Deshaciendo…')
    release()
    await expect(markPart(page, 'Superficies', 'Cocina')).toBeVisible()
    await expect(status).toHaveText('Llevas 0 %')
  })

  test('mientras se guarda una tarea sin partes, su círculo también muestra la animación y dice «Marcando…»', async ({ page }) => {
    await signIn(page, uniqueEmail())
    const card = task(page, 'Cristales y espejos')
    const release = await holdRequests(page, '**/rest/v1/task_rounds*')
    await card.getByRole('button', { name: 'Marcar Cristales y espejos como hecha' }).click()
    await expect(card.getByRole('button', { name: 'Marcar Cristales y espejos como hecha' })).toHaveAttribute('aria-busy', 'true')
    await expect(card.locator('.check-circle-spinner')).toBeVisible()
    await expect(card.getByRole('status')).toHaveText('Marcando…')
    await expect(card).not.toContainText('Guardando…')
    release()
    await expect(card).toContainText(dueOn(addDays(todayInMadrid(), 30)))
  })

  test('con «menos movimiento», el círculo no gira mientras se guarda', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await signInWithSurfaces(page)
    const release = await holdRequests(page, '**/rest/v1/task_part_completions*')
    await markPart(page, 'Superficies', 'Cocina').click()
    await expect(markPart(page, 'Superficies', 'Cocina').locator('.check-circle-spinner')).toHaveCSS('animation-name', 'none')
    release()
    await expect(undoPart(page, 'Superficies', 'Cocina')).toBeVisible()
  })

  test('para el lector de pantalla, cada círculo dice qué hace', async ({ page }) => {
    await signInWithSurfaces(page)
    await markPart(page, 'Superficies', 'Salón').click()
    // Sin texto que se vea: lo dice su nombre.
    await expect(taskParts(task(page, 'Superficies')).getByRole('button')).toHaveText(['', '', ''])
    await expect(markPart(page, 'Superficies', 'Cocina')).toBeVisible()
    await expect(undoPart(page, 'Superficies', 'Salón')).toBeVisible()
    await expect(markPart(page, 'Superficies', 'Dormitorio')).toBeVisible()
  })

  test.describe('en inglés', () => {
    test.use({ locale: 'en-US' })

    test('los círculos dicen «Mark … as done» y «Undo …», y al guardar, «Marking…» y «Undoing…»', async ({
      page,
    }) => {
      const email = uniqueEmail()
      await signInInEnglish(page, email)
      await setAllTasksCreatedOn(email, addDays(todayInMadrid(), -30))
      await page.reload()
      const surfaces = taskInEnglish(page, 'Surfaces')
      await openTaskParts(surfaces)

      let release = await holdRequests(page, '**/rest/v1/task_part_completions*')
      await surfaces.getByRole('button', { name: 'Mark Kitchen in Surfaces as done' }).click()
      await expect(surfaces.getByRole('status')).toHaveText('Marking…')
      release()
      const undo = surfaces.getByRole('button', { name: 'Undo Kitchen' })
      await expect(undo).toHaveText('')
      await expect(taskParts(surfaces).first()).toHaveText(new RegExp(`^Kitchen 50 %\\s*Done on ${formatShortDate(todayInMadrid(), 'en')}$`))
      await page.unrouteAll({ behavior: 'wait' })

      release = await holdRequests(page, '**/rest/v1/rpc/undo_part_completion*')
      await undo.click()
      await expect(surfaces.getByRole('status')).toHaveText('Undoing…')
      release()
      await expect(surfaces.getByRole('button', { name: 'Mark Kitchen in Surfaces as done' })).toBeVisible()
    })
  })
})
