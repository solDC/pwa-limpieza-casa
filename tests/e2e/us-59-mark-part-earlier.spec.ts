import { expect, test, type Page } from '@playwright/test'
import { addDays, capitalize, formatShortDate } from '../../src/domain/dates'
import { describeHistoryDay } from '../../src/domain/history-text'
import { openTaskActions, openTaskParts, saveErrorNotice, signIn, signInInEnglish, task, taskInEnglish, taskParts, todayInMadrid } from './helpers/app'
import { addPastRound, archivePart, makeWeeklyInterval, setAllTasksCreatedOn } from './helpers/database'
import { dueOn } from './helpers/due'
import { uniqueEmail } from './helpers/mailbox'

// US-59 · Marcar una parte en un día anterior (#117)
//
// Necesitan Supabase en local (npx supabase start): usan su buzón de pruebas. Usan el reloj
// de verdad, sin fijarlo, y calculan las fechas esperadas a partir de hoy. «Superficies»
// (Cocina 50 %, Salón 25 % y Dormitorio 25 %) se pasa a cada 7 días, creada hace un mes, para
// que no dependan del día de la semana. Qué días se pueden elegir se prueba en
// tests/unit/domain/done-on.test.ts, y que la base de datos rechaza los demás, en
// tests/integration/complete-parts-on.test.ts.

const today = () => todayInMadrid()
const daysAgo = (days: number) => addDays(today(), -days)

/** Entra con las tareas creadas hace un mes y «Superficies» de cada 7 días. */
async function signInWithWeeklySurfaces(page: Page) {
  const email = uniqueEmail()
  await signIn(page, email)
  await setAllTasksCreatedOn(email, daysAgo(30))
  await makeWeeklyInterval(email, 'Superficies')
  await page.reload()
  return email
}

/** Abre «Marcar en otro día» de «Superficies». */
async function openMarkEarlier(page: Page) {
  await openTaskActions(task(page, 'Superficies'))
  await page.getByRole('button', { name: 'Marcar en otro día: Superficies' }).click()
  return page.getByRole('form', { name: 'Marcar en otro día: Superficies' })
}

/** Marca en otro día solo esas partes de «Superficies», el día `doneOn`. */
async function markPartsOn(page: Page, partNames: string[], doneOn: string) {
  const form = await openMarkEarlier(page)
  for (const name of ['Cocina', 'Salón', 'Dormitorio']) {
    const checkbox = form.getByRole('checkbox', { name: new RegExp(`^${name} `) })
    if ((await checkbox.count()) === 0) continue
    await checkbox.setChecked(partNames.includes(name))
  }
  await form.getByLabel('Día en que la hiciste').fill(doneOn)
  await form.getByRole('button', { name: 'Guardar' }).click()
  await expect(form).toHaveCount(0)
}

const progress = (page: Page, percent: number) =>
  task(page, 'Superficies').getByRole('button', { name: new RegExp(`^Partes de Superficies · ${percent} %$`) })

test.describe('US-59 · Marcar una parte en un día anterior', () => {
  test('en «Marcar en otro día» salen las partes que faltan, todas elegidas', async ({ page }) => {
    await signInWithWeeklySurfaces(page)
    const form = await openMarkEarlier(page)
    await expect(form.getByRole('group', { name: 'Partes hechas ese día' })).toBeVisible()
    await expect(form.getByRole('checkbox')).toHaveCount(3)
    for (const name of ['Cocina 50 %', 'Salón 25 %', 'Dormitorio 25 %']) {
      await expect(form.getByRole('checkbox', { name })).toBeChecked()
    }
  })

  test('si las partes han cambiado en otro dispositivo, el formulario se pone al día con ellas', async ({ page }) => {
    const email = await signInWithWeeklySurfaces(page)
    const form = await openMarkEarlier(page)
    await expect(form.getByRole('checkbox')).toHaveCount(3)
    // En otro dispositivo, se quita Dormitorio (su peso pasa a Salón).
    await archivePart(email, 'Superficies', 'Dormitorio', 'Salón')

    await form.getByLabel('Día en que la hiciste').fill(daysAgo(1))
    await form.getByRole('button', { name: 'Guardar' }).click()

    // Falla: lo dice, la lista se vuelve a cargar y el formulario ya no ofrece la parte quitada.
    const notice = saveErrorNotice(page, 'Superficies')
    await expect(notice).toBeVisible()
    await notice.getByRole('button', { name: 'Cerrar' }).click()
    await expect(form.getByRole('checkbox')).toHaveCount(2)
    await expect(form.getByRole('checkbox', { name: 'Salón 50 %' })).toBeChecked()
    await form.getByRole('button', { name: 'Guardar' }).click()
    await expect(form).toHaveCount(0)
    await expect(progress(page, 100)).toHaveCount(0)
  })

  test('puedo marcar una parte un día anterior y otra hoy, con «Marcar»', async ({ page }) => {
    await signInWithWeeklySurfaces(page)
    await markPartsOn(page, ['Cocina'], daysAgo(1))
    await expect(progress(page, 50)).toBeVisible()

    // La otra, hoy, como siempre.
    await progress(page, 50).click()
    await task(page, 'Superficies').getByRole('button', { name: 'Marcar Salón de Superficies como hecha' }).click()
    await expect(progress(page, 75)).toBeVisible()

    await page.reload()
    await expect(progress(page, 75)).toBeVisible()
    // Las que ya están hechas no salen en el formulario.
    const form = await openMarkEarlier(page)
    await expect(form.getByRole('checkbox')).toHaveCount(1)
    await expect(form.getByRole('checkbox', { name: 'Dormitorio 25 %' })).toBeChecked()
  })

  test('con una parte hecha hoy, «Marcar en otro día» sigue saliendo para las demás', async ({ page }) => {
    await signInWithWeeklySurfaces(page)
    await progress(page, 0).click()
    await task(page, 'Superficies').getByRole('button', { name: 'Marcar Cocina de Superficies como hecha' }).click()
    await expect(progress(page, 50)).toBeVisible()

    await markPartsOn(page, ['Salón'], daysAgo(2))
    await expect(progress(page, 75)).toBeVisible()
  })

  test('tengo que elegir al menos una parte', async ({ page }) => {
    await signInWithWeeklySurfaces(page)
    const form = await openMarkEarlier(page)
    for (const checkbox of await form.getByRole('checkbox').all()) await checkbox.uncheck()
    await form.getByRole('button', { name: 'Guardar' }).click()
    await expect(form).toContainText('Elige al menos una parte.')
    await expect(form.getByRole('group', { name: 'Partes hechas ese día' })).toBeFocused()
    // Otra vez, desde el día: el foco vuelve a las partes.
    await form.getByLabel('Día en que la hiciste').focus()
    await form.getByRole('button', { name: 'Guardar' }).click()
    await expect(form.getByRole('group', { name: 'Partes hechas ese día' })).toBeFocused()

    await form.getByRole('checkbox', { name: 'Salón 25 %' }).check()
    await expect(form).not.toContainText('Elige al menos una parte.')
    await form.getByRole('button', { name: 'Guardar' }).click()
    await expect(progress(page, 25)).toBeVisible()
  })

  test('no puedo elegir un día futuro ni anterior al inicio de la vuelta', async ({ page }) => {
    const email = await signInWithWeeklySurfaces(page)
    // Hecha hace 3 días: la vuelta en curso empieza después.
    await addPastRound(email, 'Superficies', { startsOn: daysAgo(10), dueBy: null, completedOn: daysAgo(3) })
    await page.reload()
    const form = await openMarkEarlier(page)
    const day = form.getByLabel('Día en que la hiciste')
    const warning = `Elige un día del ${formatShortDate(daysAgo(2), 'es')} a hoy.`
    await form.getByRole('checkbox', { name: 'Salón 25 %' }).uncheck()
    await form.getByRole('checkbox', { name: 'Dormitorio 25 %' }).uncheck()

    await day.fill(daysAgo(3))
    await form.getByRole('button', { name: 'Guardar' }).click()
    await expect(form).toContainText(warning)
    await expect(day).toBeFocused()

    await day.fill(addDays(today(), 1))
    await form.getByRole('button', { name: 'Guardar' }).click()
    await expect(form).toContainText(warning)
    await expect(progress(page, 0)).toBeVisible()

    await day.fill(daysAgo(2))
    await expect(form).not.toContainText(warning)
    await form.getByRole('button', { name: 'Guardar' }).click()
    await expect(progress(page, 50)).toBeVisible()
  })

  test('con la última parte, la vuelta queda terminada el día de la última hecha y la próxima se cuenta desde él', async ({
    page,
  }) => {
    await signInWithWeeklySurfaces(page)
    await markPartsOn(page, ['Cocina'], daysAgo(2))
    await expect(progress(page, 50)).toBeVisible()
    // Las que faltan, un día antes: la última hecha sigue siendo Cocina, hace 2 días.
    await markPartsOn(page, ['Salón', 'Dormitorio'], daysAgo(4))

    // Cada 7 días: desde hace 2 días, toca dentro de 5.
    const next = dueOn(addDays(today(), 5))
    await expect(task(page, 'Superficies')).toContainText(next)
    await page.reload()
    await expect(task(page, 'Superficies')).toContainText(next)
  })

  test('en «Qué toca», cada parte hecha dice el día en que se hizo', async ({ page }) => {
    await signInWithWeeklySurfaces(page)
    await markPartsOn(page, ['Cocina'], daysAgo(2))
    await openTaskParts(task(page, 'Superficies'))
    await task(page, 'Superficies').getByRole('button', { name: 'Marcar Salón de Superficies como hecha' }).click()

    // Se ve «Sáb 5 dic» debajo del nombre (US-65), y el lector de pantalla lee «Hecha el Sáb 5 dic».
    const parts = taskParts(task(page, 'Superficies'))
    await expect(parts).toHaveText([
      new RegExp(`^Cocina 50 %\\s*Hecha el ${capitalize(formatShortDate(daysAgo(2), 'es'))}$`),
      new RegExp(`^Salón 25 %\\s*Hecha el ${capitalize(formatShortDate(today(), 'es'))}$`),
      /^Dormitorio 25 %$/,
    ])
    await expect(parts.first().getByText(capitalize(formatShortDate(daysAgo(2), 'es')))).toBeVisible()
    // «Hecha el» no se ve: es solo para el lector de pantalla.
    await expect(parts.first().getByText('Hecha el', { exact: true })).toHaveClass('visually-hidden')
  })

  test('en el histórico, cada parte hecha dice el día en que se hizo', async ({ page }) => {
    await signInWithWeeklySurfaces(page)
    await markPartsOn(page, ['Cocina'], daysAgo(2))
    await markPartsOn(page, ['Salón', 'Dormitorio'], daysAgo(4))

    await page.getByRole('button', { name: 'Histórico' }).click()
    const entry = page
      .getByRole('region', { name: describeHistoryDay(daysAgo(2), today(), 'es'), exact: true })
      .getByRole('listitem')
      .filter({ has: page.getByText('Superficies', { exact: true }) })
    await entry.getByRole('button', { name: 'Detalle de Superficies · 100 %' }).click()
    await expect(entry.getByRole('list', { name: 'Partes' }).getByRole('listitem')).toHaveText([
      new RegExp(`^Cocina 50 %\\s*Hecha el ${formatShortDate(daysAgo(2), 'es')}$`),
      new RegExp(`^Salón 25 %\\s*Hecha el ${formatShortDate(daysAgo(4), 'es')}$`),
      new RegExp(`^Dormitorio 25 %\\s*Hecha el ${formatShortDate(daysAgo(4), 'es')}$`),
    ])
    await expect(
      entry.getByRole('list', { name: 'Partes' }).getByRole('listitem').first().getByText('Hecha el', { exact: true }),
    ).toHaveClass('visually-hidden')
  })

  test('sin partes, «Marcar en otro día» sigue siendo solo el día', async ({ page }) => {
    await signInWithWeeklySurfaces(page)
    await openTaskActions(task(page, 'Baño'))
    await page.getByRole('button', { name: 'Marcar en otro día: Baño' }).click()
    const form = page.getByRole('form', { name: 'Marcar en otro día: Baño' })
    await expect(form.getByLabel('Día en que la hiciste')).toBeVisible()
    await expect(form.getByRole('checkbox')).toHaveCount(0)
  })

  test.describe('en inglés', () => {
    test.use({ locale: 'en-US' })

    test('«Parts done that day»', async ({ page }) => {
      const email = uniqueEmail()
      await signInInEnglish(page, email)
      await setAllTasksCreatedOn(email, daysAgo(30))
      await makeWeeklyInterval(email, 'Superficies')
      await page.reload()
      await openTaskActions(taskInEnglish(page, 'Surfaces'))
      await page.getByRole('button', { name: 'Mark on another day: Surfaces' }).click()
      const form = page.getByRole('form', { name: 'Mark on another day: Surfaces' })
      await expect(form.getByRole('group', { name: 'Parts done that day' })).toBeVisible()
      for (const checkbox of await form.getByRole('checkbox').all()) await checkbox.uncheck()
      await form.getByRole('button', { name: 'Save' }).click()
      await expect(form).toContainText('Choose at least one part.')
    })
  })
})
