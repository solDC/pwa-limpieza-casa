import { expect, test, type Locator, type Page } from '@playwright/test'
import { signIn, signInInEnglish, task, taskInEnglish } from './helpers/app'
import { setAllTasksCreatedOn, setTaskCreatedOn } from './helpers/database'
import { uniqueEmail } from './helpers/mailbox'

// US-64 · La situación de cada tarea, de un vistazo (#141)
//
// Necesitan Supabase en local (npx supabase start): usan su buzón de pruebas y preparan
// en la base de datos tareas creadas hace días (helpers/database.ts).
//
// El reloj del navegador se fija en días pasados: aquí no se marca nada, así que la fecha de
// la base de datos no importa. Los textos de todos los casos (fin de mes, singular y plural,
// las de fin de semana), en tests/unit/domain/frequency.test.ts.

// Los colores de las etiquetas (src/styles.css): amarillo claro, verde y gris.
const YELLOW = 'rgb(250, 240, 205)'
const GREEN = 'rgb(229, 234, 223)'
const GREY = 'rgb(238, 235, 229)'

const badge = (card: Locator) => card.locator('.due-badge')
const note = (card: Locator) => card.locator('.due-note')

/** «Tocaba el …» va al lado de la etiqueta, en la misma línea, no debajo. */
async function expectNoteBeside(card: Locator) {
  const pill = (await badge(card).boundingBox())!
  const beside = (await note(card).boundingBox())!
  expect(beside.x).toBeGreaterThanOrEqual(pill.x + pill.width)
  expect(beside.y).toBeLessThan(pill.y + pill.height)
}

/** Entra el miércoles 28 oct 2026 con las tareas creadas el 1 oct. */
async function signInOnWednesday(page: Page, english = false): Promise<string> {
  const email = uniqueEmail()
  await page.clock.setFixedTime(new Date('2026-10-28T12:00:00+01:00'))
  if (english) await signInInEnglish(page, email)
  else await signIn(page, email)
  await setAllTasksCreatedOn(email, '2026-10-01')
  return email
}

test.describe('US-64 · La situación de cada tarea, de un vistazo', () => {
  test('una retrasada lleva una etiqueta amarilla con los días de retraso y, al lado, fuera de ella, cuándo tocaba', async ({
    page,
  }) => {
    const email = await signInOnWednesday(page)
    await setTaskCreatedOn(email, 'Baño', '2026-09-16')
    await page.reload()

    // Con dos cifras y en una tarea con el círculo para marcarla, que le quita sitio.
    const bathroom = task(page, 'Baño')
    await expect(badge(bathroom)).toHaveText('42 días de retraso')
    await expect(badge(bathroom)).toHaveCSS('background-color', YELLOW)
    await expect(note(bathroom)).toHaveText('Tocaba el mié 16 sep')
    await expect(badge(bathroom)).not.toContainText('Tocaba')
    await expectNoteBeside(bathroom)

    // Las de fin de semana tocaban el finde.
    const surfaces = task(page, 'Superficies')
    await expect(badge(surfaces)).toHaveText('3 días de retraso')
    await expect(note(surfaces)).toHaveText('Tocaba el finde del 24 oct')
    await expectNoteBeside(surfaces)
  })

  test('una que toca hoy lleva una etiqueta verde: «Toca hoy», o «Toca este finde» en las de fin de semana', async ({
    page,
  }) => {
    const email = await signInOnWednesday(page)
    await setTaskCreatedOn(email, 'Cristales y espejos', '2026-10-28')
    await page.reload()

    const windows = task(page, 'Cristales y espejos')
    await expect(badge(windows)).toHaveText('Toca hoy')
    await expect(badge(windows)).toHaveCSS('background-color', GREEN)
    await expect(note(windows)).toHaveCount(0)

    // El sábado y el domingo de su finde.
    for (const day of ['2026-10-31', '2026-11-01']) {
      await page.clock.setFixedTime(new Date(`${day}T12:00:00+01:00`))
      await page.reload()
      await expect(badge(task(page, 'Superficies'))).toHaveText('Toca este finde')
      await expect(badge(task(page, 'Superficies'))).toHaveCSS('background-color', GREEN)
    }
  })

  test('una que toca más adelante lleva una etiqueta gris con el día y cuánto falta; una puntual sin fecha, «Sin fecha»', async ({
    page,
  }) => {
    const email = await signInOnWednesday(page)
    await setTaskCreatedOn(email, 'Baño', '2026-10-29')
    await setTaskCreatedOn(email, 'Cristales y espejos', '2026-10-31')
    await page.reload()

    await expect(badge(task(page, 'Baño'))).toHaveText('Jue 29 oct · Mañana')
    await expect(badge(task(page, 'Cristales y espejos'))).toHaveText('Sáb 31 oct · En 3 días')
    await expect(badge(task(page, 'Aspirar cosas de Cati'))).toHaveText('Finde del 5 dic · En 38 días')
    await expect(badge(task(page, 'Cepillar suelo'))).toHaveText('Sin fecha')
    for (const name of ['Baño', 'Cristales y espejos', 'Aspirar cosas de Cati', 'Cepillar suelo']) {
      await expect(badge(task(page, name))).toHaveCSS('background-color', GREY)
      await expect(note(task(page, name))).toHaveCount(0)
    }
  })

  test.describe('en inglés', () => {
    test.use({ locale: 'en-US' })

    test('sale en el idioma elegido', async ({ page }) => {
      const email = await signInOnWednesday(page, true)
      await setTaskCreatedOn(email, 'Baño', '2026-10-26')
      await setTaskCreatedOn(email, 'Cristales y espejos', '2026-10-28')
      await page.reload()

      await expect(badge(taskInEnglish(page, 'Bathroom'))).toHaveText('2 days overdue')
      await expect(note(taskInEnglish(page, 'Bathroom'))).toHaveText('Was due Mon 26 Oct')
      await expect(note(taskInEnglish(page, 'Surfaces'))).toHaveText('Was due the weekend of 24 Oct')
      await expect(badge(taskInEnglish(page, 'Windows and mirrors'))).toHaveText('Due today')
      await expect(badge(taskInEnglish(page, 'Vacuum Cati’s things'))).toHaveText('Weekend of 5 Dec · In 38 days')
      await expect(badge(taskInEnglish(page, 'Scrub the floor'))).toHaveText('No date')
    })
  })
})
