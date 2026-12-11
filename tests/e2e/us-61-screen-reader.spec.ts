import { expect, test, type Page } from '@playwright/test'
import { addDays } from '../../src/domain/dates'
import {
  languageButton,
  markPart,
  openSettings,
  openTaskActions,
  openTaskParts,
  returnToApp,
  signInInEnglish,
  signInWithSurfaces,
  signInWithTasksFrom,
  task,
  taskInEnglish,
  todayInMadrid,
} from './helpers/app'
import { setAllTasksCreatedOn } from './helpers/database'
import { dueOn } from './helpers/due'
import { uniqueEmail } from './helpers/mailbox'

// US-61 · La app se entiende con lector de pantalla (#121)
//
// Necesitan Supabase en local (npx supabase start): usan su buzón de pruebas. Lo que lee el
// lector se comprueba en lo que lee: los avisos (`role="status"`, que se leen al cambiar) y los
// nombres de los botones.

/** La lista de «Qué toca». */
const list = (page: Page) => page.getByRole('list', { name: /^(Tus tareas|Your tasks)$/ })

/** Lo que dicen los avisos de las tarjetas, uno por tarjeta. */
async function cardAnnouncements(page: Page) {
  return list(page).getByRole('status').allTextContents()
}

test.describe('US-61 · La app se entiende con lector de pantalla', () => {
  test('al marcar, el aviso de esa tarjeta dice lo que cambia; al cambiar de idioma no se lee nada de las tarjetas', async ({
    page,
  }) => {
    await signInWithSurfaces(page)
    // Solo se leen los avisos, y empiezan vacíos: ni la etiqueta de cuándo toca ni el % se
    // leen solos al cambiar.
    await expect(list(page).locator('[aria-live]:not([role="status"])')).toHaveCount(0)
    expect((await cardAnnouncements(page)).every((text) => text === '')).toBe(true)

    // Una parte: el aviso dice cuánto se lleva.
    await markPart(page, 'Superficies', 'Cocina').click()
    await expect(task(page, 'Superficies').getByRole('status')).toHaveText('Llevas 50 %')

    // Una tarea sin partes: el aviso dice cuándo vuelve a tocar.
    await task(page, 'Baño').getByRole('button', { name: 'Marcar Baño como hecha' }).click()
    await expect(task(page, 'Baño').getByRole('status')).toHaveText(dueOn(addDays(todayInMadrid(), 3)))

    // Al cambiar de idioma, cambian todas las etiquetas, pero ningún aviso dice nada.
    await openSettings(page)
    await languageButton(page, 'English').click()
    await expect(taskInEnglish(page, 'Bathroom')).toContainText('In 3 days')
    expect((await cardAnnouncements(page)).every((text) => text === '')).toBe(true)
    // Y al volver al de antes, tampoco: lo de antes no se vuelve a leer.
    await languageButton(page, 'Español').click()
    await expect(task(page, 'Baño')).toContainText('En 3 días')
    expect((await cardAnnouncements(page)).every((text) => text === '')).toBe(true)
  })

  test('lo que cambia con un formulario o al ponerse al día la lista no se anuncia', async ({ page }) => {
    await signInWithSurfaces(page)
    await markPart(page, 'Superficies', 'Cocina').click()
    const status = task(page, 'Superficies').getByRole('status')
    await expect(status).toHaveText('Llevas 50 %')

    // Al volver a la app, la lista se pone al día (US-55): el aviso no cambia ni se repite.
    await returnToApp(page)
    await expect(status).toHaveText('Llevas 50 %')

    // Al abrir un formulario, el aviso se vacía: lo que cambie al guardarlo no se lee.
    await openTaskActions(task(page, 'Superficies'))
    await task(page, 'Superficies').getByRole('button', { name: 'Cambiar nombre de Superficies' }).click()
    await expect(status).toHaveText('')
  })

  test('al cambiar de día con la app abierta, no se lee nada de las tarjetas', async ({ page }) => {
    // El reloj del navegador, controlado desde el principio, para pasar al día siguiente.
    await page.clock.install()
    await signInWithTasksFrom(page, 0, 'Baño')
    await task(page, 'Baño').getByRole('button', { name: 'Marcar Baño como hecha' }).click()
    await expect(task(page, 'Baño').getByRole('status')).toHaveText(dueOn(addDays(todayInMadrid(), 3)))

    await page.clock.fastForward('24:00:00')
    await expect(task(page, 'Baño')).toContainText(dueOn(addDays(todayInMadrid(), 3), addDays(todayInMadrid(), 1)))
    expect((await cardAnnouncements(page)).every((text) => text === '')).toBe(true)
  })

  test('los botones «Marcar» y «Partes» dicen de qué tarea son', async ({ page }) => {
    await signInWithSurfaces(page)
    const surfaces = task(page, 'Superficies')
    await expect(task(page, 'Baño').getByRole('button', { name: 'Marcar Baño como hecha', exact: true })).toBeVisible()
    await expect(surfaces.getByRole('button', { name: 'Partes de Superficies · 0 %', exact: true })).toBeVisible()
    await expect(surfaces.getByRole('button', { name: 'Marcar Cocina de Superficies como hecha', exact: true })).toBeVisible()
    await expect(surfaces.getByRole('button', { name: 'Marcar todo como hecho: Superficies', exact: true })).toBeVisible()

    await markPart(page, 'Superficies', 'Cocina').click()
    await expect(surfaces.getByRole('button', { name: 'Deshacer Cocina de Superficies', exact: true })).toBeVisible()
    await expect(surfaces.getByRole('button', { name: 'Partes de Superficies · 50 %', exact: true })).toBeVisible()
  })

  test('en la lista de botones de «Qué toca» no hay dos con el mismo nombre', async ({ page }) => {
    await signInWithSurfaces(page)
    await expect(task(page, 'Baño').getByRole('button', { name: 'Marcar Baño como hecha' })).toBeVisible()
    const names = await page
      .getByRole('region', { name: 'Qué toca', exact: true })
      .getByRole('button')
      .evaluateAll((buttons) => buttons.map((button) => button.getAttribute('aria-label') ?? button.textContent ?? ''))
    expect(names.length).toBeGreaterThan(10)
    expect(names.filter((name, index) => names.indexOf(name) !== index)).toEqual([])
  })

  test.describe('en inglés', () => {
    test.use({ locale: 'en-US' })

    test('«Mark Bathroom as done», «Parts of Surfaces · 0 %» y las partes con su tarea', async ({ page }) => {
      const email = uniqueEmail()
      await signInInEnglish(page, email)
      await expect(list(page)).toBeVisible()
      await setAllTasksCreatedOn(email, addDays(todayInMadrid(), -30))
      await page.reload()
      await openTaskParts(taskInEnglish(page, 'Surfaces'))
      await expect(taskInEnglish(page, 'Bathroom').getByRole('button', { name: 'Mark Bathroom as done', exact: true })).toBeVisible()
      const surfaces = taskInEnglish(page, 'Surfaces')
      await expect(surfaces.getByRole('button', { name: 'Parts of Surfaces · 0 %', exact: true })).toBeVisible()
      await expect(surfaces.getByRole('button', { name: 'Mark Kitchen in Surfaces as done', exact: true })).toBeVisible()
      await expect(surfaces.getByRole('button', { name: 'Mark all as done: Surfaces', exact: true })).toBeVisible()
      await surfaces.getByRole('button', { name: 'Mark Kitchen in Surfaces as done', exact: true }).click()
      await expect(surfaces.getByRole('status')).toHaveText('50 % done')
      await expect(surfaces.getByRole('button', { name: 'Undo Kitchen in Surfaces', exact: true })).toBeVisible()
    })
  })
})
