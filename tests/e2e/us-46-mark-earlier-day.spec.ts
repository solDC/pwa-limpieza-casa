import { expect, test, type Page } from '@playwright/test'
import { addDays, formatShortDate } from '../../src/domain/dates'
import { openTaskActions, signIn, signInInEnglish, task, taskActions, taskInEnglish, todayInMadrid } from './helpers/app'
import { addPastRound, makeIntervalWithPartDoneDaysAgo, setAllTasksCreatedOn } from './helpers/database'
import { uniqueEmail } from './helpers/mailbox'

// US-46 · Marcar como hecha en un día anterior (#65)
//
// Necesitan Supabase en local (npx supabase start): usan su buzón de pruebas. Usan el reloj
// de verdad, sin fijarlo, y calculan las fechas esperadas a partir de hoy. Qué días se pueden
// elegir en cada tipo de tarea se prueba en tests/unit/domain/done-on.test.ts, y que la base
// de datos rechaza los demás, en tests/integration/complete-task-on.test.ts.

const today = () => todayInMadrid()
const daysAgo = (days: number) => addDays(today(), -days)

/** Entra con las tareas creadas hace un mes, para que haya días anteriores que elegir. */
async function signInWithOldTasks(page: Page) {
  const email = uniqueEmail()
  await signIn(page, email)
  await setAllTasksCreatedOn(email, daysAgo(30))
  await page.reload()
  return email
}

/** Abre «Marcar en otro día» de esa tarea. */
async function openMarkEarlier(page: Page, name: string) {
  await openTaskActions(task(page, name))
  await page.getByRole('button', { name: `Marcar ${name} en otro día` }).click()
  return page.getByRole('form', { name: `Marcar ${name} en otro día` })
}

test.describe('US-46 · Marcar como hecha en un día anterior', () => {
  test('el botón de la tarea dice «Hecha hoy» y la marca hoy', async ({ page }) => {
    await signIn(page, uniqueEmail())
    const button = task(page, 'Baño').getByRole('button', { name: 'Marcar como hecha hoy' })
    await expect(button).toHaveText('Hecha hoy')

    await button.click()
    await expect(task(page, 'Baño')).toContainText(`Toca: ${formatShortDate(addDays(today(), 3), 'es')}`)
  })

  test('desde el menú, «Marcar en otro día» con ayer elegido: la vuelta sale ayer en el histórico', async ({ page }) => {
    await signInWithOldTasks(page)
    const form = await openMarkEarlier(page, 'Baño')
    const day = form.getByLabel('Día en que la hiciste')
    await expect(day).toHaveValue(daysAgo(1))
    await expect(day).toBeFocused()

    await form.getByRole('button', { name: 'Guardar' }).click()
    await expect(form).toHaveCount(0)

    await page.getByRole('button', { name: 'Histórico' }).click()
    await expect(page.getByRole('region', { name: 'Ayer' })).toContainText('Baño')
    await expect(page.getByRole('region', { name: 'Hoy' })).toHaveCount(0)
  })

  test('la próxima vez se cuenta desde el día elegido', async ({ page }) => {
    await signInWithOldTasks(page)
    const form = await openMarkEarlier(page, 'Baño')
    await form.getByLabel('Día en que la hiciste').fill(daysAgo(2))
    await form.getByRole('button', { name: 'Guardar' }).click()

    // Cada 3 días: desde hace 2 días, toca mañana.
    await expect(task(page, 'Baño')).toContainText('Toca: mañana')
    await page.reload()
    await expect(task(page, 'Baño')).toContainText('Toca: mañana')
  })

  test('no puedo elegir un día futuro ni anterior a la última vez que la hice', async ({ page }) => {
    const email = await signInWithOldTasks(page)
    await addPastRound(email, 'Baño', { startsOn: daysAgo(6), dueBy: null, completedOn: daysAgo(3) })
    await page.reload()
    const form = await openMarkEarlier(page, 'Baño')
    const day = form.getByLabel('Día en que la hiciste')
    const warning = `Elige un día del ${formatShortDate(daysAgo(2), 'es')} a hoy.`

    await day.fill(daysAgo(3))
    await form.getByRole('button', { name: 'Guardar' }).click()
    await expect(form).toContainText(warning)
    await expect(day).toBeFocused()

    await day.fill(addDays(today(), 1))
    await expect(form).toContainText(warning)

    await day.fill(daysAgo(2))
    await expect(form).not.toContainText(warning)
    await form.getByRole('button', { name: 'Guardar' }).click()
    await expect(task(page, 'Baño')).toContainText('Toca: mañana')
  })

  test('si no hay ningún día anterior que valga, no sale en el menú', async ({ page }) => {
    // Las tareas se crean hoy: el único día que vale es hoy.
    await signIn(page, uniqueEmail())
    await openTaskActions(task(page, 'Baño'))
    await expect(page.getByRole('button', { name: 'Cambiar frecuencia de Baño' })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Marcar Baño en otro día' })).toHaveCount(0)
  })

  test('una puntual marcada ayer desaparece de «Qué toca»', async ({ page }) => {
    await signInWithOldTasks(page)
    const form = await openMarkEarlier(page, 'Cepillar suelo')
    await form.getByRole('button', { name: 'Guardar' }).click()
    await expect(task(page, 'Cepillar suelo')).toHaveCount(0)
  })

  test('con partes, las que faltan quedan hechas ese día y la vuelta, terminada ese día', async ({ page }) => {
    const email = await signInWithOldTasks(page)
    // «Superficies», de cada 7 días, con Cocina hecha hace 3 días. Que Cocina sigue con su día
    // se comprueba en tests/integration/complete-task-on.test.ts.
    await makeIntervalWithPartDoneDaysAgo(email, 'Superficies', 'Cocina', 3)
    await page.reload()
    const form = await openMarkEarlier(page, 'Superficies')
    await form.getByRole('button', { name: 'Guardar' }).click()

    // Terminada ayer: toca dentro de 6 días.
    await expect(task(page, 'Superficies')).toContainText(`Toca: ${formatShortDate(addDays(today(), 6), 'es')}`)
    await page.getByRole('button', { name: 'Histórico' }).click()
    await expect(page.getByRole('region', { name: 'Ayer' })).toContainText('Superficies')
  })

  test('si falla el guardado, lo dice y la tarea sigue sin hacer', async ({ page }) => {
    await signInWithOldTasks(page)
    await page.route('**/rest/v1/rpc/complete_task_on*', (route) => route.abort('internetdisconnected'))
    const form = await openMarkEarlier(page, 'Baño')
    await form.getByRole('button', { name: 'Guardar' }).click()

    await expect(form.getByRole('alert')).toHaveText('No se ha podido guardar. Revisa la conexión e inténtalo de nuevo.')
    await expect(form.getByRole('button', { name: 'Guardar' })).toBeEnabled()
    await form.getByRole('button', { name: 'Cancelar' }).click()
    await expect(taskActions(task(page, 'Baño'))).toBeFocused()
    await expect(task(page, 'Baño').getByRole('button', { name: 'Marcar como hecha hoy' })).toBeVisible()
  })

  test.describe('en inglés', () => {
    test.use({ locale: 'en-US' })

    test('«Done today» y «Mark on another day»', async ({ page }) => {
      const email = uniqueEmail()
      await signInInEnglish(page, email)
      await expect(taskInEnglish(page, 'Bathroom').getByRole('button', { name: 'Mark as done today' })).toHaveText('Done today')

      await setAllTasksCreatedOn(email, daysAgo(30))
      await page.reload()
      await openTaskActions(taskInEnglish(page, 'Bathroom'))
      await page.getByRole('button', { name: 'Mark Bathroom on another day' }).click()
      const form = page.getByRole('form', { name: 'Mark Bathroom on another day' })
      await expect(form.getByLabel('Day you did it')).toHaveValue(daysAgo(1))
      await form.getByLabel('Day you did it').fill(addDays(today(), 1))
      await form.getByRole('button', { name: 'Save' }).click()
      await expect(form).toContainText(`Choose a day from ${formatShortDate(addDays(today(), -30), 'en')} to today.`)
    })
  })
})
