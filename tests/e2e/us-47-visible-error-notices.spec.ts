import { expect, test, type Page, type Route } from '@playwright/test'
import { addDays, localDateIn } from '../../src/domain/dates'
import {
  openTaskActions,
  openTaskParts,
  saveErrorNotice,
  signIn,
  signInInEnglish,
  task,
  taskInEnglish,
  todayInMadrid,
} from './helpers/app'
import { completeOneOffTask, setAllTasksCreatedOn } from './helpers/database'
import { uniqueEmail } from './helpers/mailbox'

// US-47 · Avisos de error visibles (#67)
//
// Necesitan Supabase en local (npx supabase start): usan su buzón de pruebas.
// Si la base de datos rechaza el día, cuándo es que ha cambiado el día y cuándo que va mal la
// fecha del dispositivo se prueba en tests/unit/domain/errors.test.ts.

const SAVE_FAILED = 'No se ha podido guardar. Revisa la conexión e inténtalo de nuevo.'

function markDone(page: Page, taskName: string) {
  return task(page, taskName).getByRole('button', { name: `Marcar ${taskName} como hecha` })
}

/** Una respuesta de error de la base de datos, con su código. */
function databaseError(code: string, status = 400) {
  return (route: Route) =>
    route.fulfill({
      status,
      contentType: 'application/json',
      body: JSON.stringify({ code, message: 'error', details: null, hint: null }),
    })
}

/**
 * Ese día a esa hora en Madrid, con su desfase de ese día: +01:00 en invierno y +02:00 en
 * verano (las pruebas usan el día de hoy, así que pueden caer en cualquiera de los dos).
 */
function inMadrid(day: string, time: string) {
  const candidates = ['+01:00', '+02:00'].map((offset) => new Date(`${day}T${time}${offset}`))
  const madrid = (instant: Date) =>
    `${localDateIn('Europe/Madrid', instant)} ${instant.toLocaleTimeString('en-GB', { timeZone: 'Europe/Madrid' })}`
  const found = candidates.find((instant) => madrid(instant) === `${day} ${time}`)
  if (!found) throw new Error(`No existe ${day} ${time} en Madrid`)
  return found
}

/**
 * Entra con el dispositivo ayer a las 23:58: la lista es la de ayer. Baño se ha creado hoy (la
 * base de datos usa la hora de verdad), así que con la lista de ayer toca mañana.
 */
async function signInYesterdayNight(page: Page) {
  await page.clock.install({ time: inMadrid(addDays(todayInMadrid(), -1), '23:58:00') })
  await signIn(page, uniqueEmail())
  await expect(task(page, 'Baño')).toContainText('· Mañana')
}

test.describe('US-47 · Avisos de error visibles', () => {
  test('si no se puede marcar una tarea, sale un aviso con su nombre y el motivo, aunque se haya bajado en la lista', async ({
    page,
  }) => {
    await signIn(page, uniqueEmail())
    await page.route('**/rest/v1/task_rounds*', (route) => route.abort('internetdisconnected'))
    // La última de la lista: hay que bajar para verla.
    await markDone(page, 'Limpiar juntas').scrollIntoViewIfNeeded()
    await markDone(page, 'Limpiar juntas').click()

    const notice = saveErrorNotice(page, 'Limpiar juntas')
    await expect(notice).toContainText(SAVE_FAILED)
    await expect(notice).toBeInViewport()
    // El aviso sustituye al de dentro de la tarjeta.
    await expect(task(page, 'Limpiar juntas').getByRole('alert')).toHaveCount(0)
    await expect(markDone(page, 'Limpiar juntas')).toBeEnabled()
  })

  test('al marcar una parte, el aviso lleva también su nombre; con «Marcar todo como hecho», solo el de la tarea', async ({
    page,
  }) => {
    // Creada hace un mes: si fuera de hoy y hoy es entre semana, la vuelta de Superficies
    // empezaría el sábado y sus partes aún no se podrían marcar (US-48).
    const email = uniqueEmail()
    await signIn(page, email)
    await setAllTasksCreatedOn(email, addDays(todayInMadrid(), -30))
    await page.reload()
    await page.route('**/rest/v1/task_part_completions*', (route) => route.abort('internetdisconnected'))
    const surfaces = task(page, 'Superficies')
    await openTaskParts(surfaces)

    await surfaces.getByRole('button', { name: 'Marcar Cocina de Superficies como hecha' }).click()
    await expect(saveErrorNotice(page, 'Superficies · Cocina')).toContainText(SAVE_FAILED)
    await saveErrorNotice(page, 'Superficies · Cocina').getByRole('button', { name: 'Cerrar' }).click()

    await surfaces.getByRole('button', { name: 'Marcar todo como hecho' }).click()
    await expect(saveErrorNotice(page, 'Superficies')).toContainText(SAVE_FAILED)
  })

  test('con «Marcar en otro día», el aviso sale igual, y el formulario sigue abierto con el día elegido', async ({ page }) => {
    const email = uniqueEmail()
    await signIn(page, email)
    await setAllTasksCreatedOn(email, addDays(todayInMadrid(), -30))
    await page.reload()
    await page.route('**/rest/v1/rpc/complete_task_on*', (route) => route.abort('internetdisconnected'))

    await openTaskActions(task(page, 'Baño'))
    await page.getByRole('button', { name: 'Marcar en otro día: Baño' }).click()
    const form = page.getByRole('form', { name: 'Marcar en otro día: Baño' })
    const yesterday = addDays(todayInMadrid(), -1)
    await form.getByLabel('Día en que la hiciste').fill(yesterday)
    await form.getByRole('button', { name: 'Guardar' }).click()

    await expect(saveErrorNotice(page, 'Baño')).toContainText(SAVE_FAILED)
    await saveErrorNotice(page, 'Baño').getByRole('button', { name: 'Cerrar' }).click()
    await expect(form.getByLabel('Día en que la hiciste')).toHaveValue(yesterday)
    await expect(form.getByRole('alert')).toHaveCount(0)
  })

  test('el aviso se queda hasta pulsar «Cerrar», y el foco vuelve al botón pulsado', async ({ page }) => {
    await signIn(page, uniqueEmail())
    await page.route('**/rest/v1/task_rounds*', (route) => route.abort('internetdisconnected'))
    await markDone(page, 'Baño').click()

    const notice = saveErrorNotice(page, 'Baño')
    await expect(notice).toBeVisible()
    await expect(notice.getByRole('button', { name: 'Cerrar' })).toBeFocused()
    // Sigue ahí aunque pase el tiempo.
    await page.waitForTimeout(3_000)
    await expect(notice).toBeVisible()

    await notice.getByRole('button', { name: 'Cerrar' }).click()
    await expect(notice).toHaveCount(0)
    await expect(markDone(page, 'Baño')).toBeFocused()
  })

  test('si una puntual ya estaba hecha en otro dispositivo y desaparece de la lista, el aviso se ve igual', async ({
    page,
  }) => {
    const email = uniqueEmail()
    await signIn(page, email)
    await expect(markDone(page, 'Cepillar suelo')).toBeVisible()
    // En otro dispositivo.
    await completeOneOffTask(email, 'Cepillar suelo')

    await markDone(page, 'Cepillar suelo').click()
    const notice = saveErrorNotice(page, 'Cepillar suelo')
    await expect(notice).toContainText('Ya estaba marcada como hecha.')
    // La lista se pone al día: la puntual ya hecha no sale.
    await expect(task(page, 'Cepillar suelo')).toHaveCount(0)
    await expect(notice).toBeVisible()
    await notice.getByRole('button', { name: 'Cerrar' }).click()
    await expect(notice).toHaveCount(0)
  })

  test('si al marcar acaba de cambiar el día, el aviso lo dice y la lista se pone al día con el día nuevo', async ({
    page,
  }) => {
    test.slow()
    await signInYesterdayNight(page)

    // Pasa la medianoche justo antes de marcar (sin que la app lo haya visto aún), y la base
    // de datos rechaza la vuelta de ayer.
    await page.route('**/rest/v1/task_rounds*', databaseError('23514'))
    await page.clock.setSystemTime(inMadrid(todayInMadrid(), '00:00:10'))
    await markDone(page, 'Cepillar suelo').click()

    const notice = saveErrorNotice(page, 'Cepillar suelo')
    await expect(notice).toContainText('No se ha guardado: acaba de cambiar el día.')
    await expect(notice).not.toContainText('la fecha de este dispositivo')
    await notice.getByRole('button', { name: 'Cerrar' }).click()
    await expect(task(page, 'Baño')).toContainText('Toca hoy')
  })

  test('también al marcar una parte: el aviso lleva la parte y dice que ha cambiado el día', async ({ page }) => {
    test.slow()
    const email = uniqueEmail()
    // El dispositivo, ayer a las 23:58, con las tareas creadas hace un mes: así Superficies ya
    // se puede marcar con la lista de ayer.
    await page.clock.install({ time: inMadrid(addDays(todayInMadrid(), -1), '23:58:00') })
    await signIn(page, email)
    await setAllTasksCreatedOn(email, addDays(todayInMadrid(), -30))
    await page.reload()
    const surfaces = task(page, 'Superficies')
    await openTaskParts(surfaces)
    await expect(surfaces.getByRole('button', { name: 'Marcar Cocina de Superficies como hecha' })).toBeVisible()

    await page.route('**/rest/v1/task_part_completions*', databaseError('23514'))
    await page.clock.setSystemTime(inMadrid(todayInMadrid(), '00:00:10'))
    await surfaces.getByRole('button', { name: 'Marcar Cocina de Superficies como hecha' }).click()

    await expect(saveErrorNotice(page, 'Superficies · Cocina')).toContainText('No se ha guardado: acaba de cambiar el día.')
  })

  test('en un formulario del menú, si acaba de cambiar el día, lo dice y la lista se pone al día', async ({ page }) => {
    test.slow()
    await signInYesterdayNight(page)
    await openTaskActions(task(page, 'Cepillar suelo'))
    await task(page, 'Cepillar suelo').getByRole('button', { name: 'Poner fecha a Cepillar suelo' }).click()
    const form = page.getByRole('form', { name: 'Fecha de Cepillar suelo' })
    await form.getByLabel('Fecha').fill(todayInMadrid())

    await page.route('**/rest/v1/rpc/set_task_due_on*', databaseError('23514'))
    await page.clock.setSystemTime(inMadrid(todayInMadrid(), '00:00:10'))
    await form.getByRole('button', { name: 'Guardar' }).click()

    await expect(form.getByRole('alert')).toContainText('No se ha guardado: acaba de cambiar el día.')
    await expect(form.getByRole('alert')).not.toContainText('la fecha de este dispositivo')
    await expect(task(page, 'Baño')).toContainText('Toca hoy')
  })

  test('si no ha cambiado el día y la base de datos lo rechaza, el aviso dice que revises la fecha del dispositivo', async ({
    page,
  }) => {
    await signIn(page, uniqueEmail())
    await page.route('**/rest/v1/task_rounds*', databaseError('23514'))
    await markDone(page, 'Baño').click()

    await expect(saveErrorNotice(page, 'Baño')).toContainText(
      'No se ha podido guardar: la fecha de este dispositivo no es la de hoy. Revisa la fecha y la hora.',
    )
  })

  test('si la sesión ha caducado, el aviso dice que vuelvas a entrar, y «Volver a entrar» lleva a entrar', async ({
    page,
  }) => {
    await signIn(page, uniqueEmail())
    await page.route('**/rest/v1/task_rounds*', databaseError('PGRST303', 401))
    await markDone(page, 'Baño').click()

    const notice = saveErrorNotice(page, 'Baño')
    await expect(notice).toContainText('No se ha guardado: tu sesión ha caducado. Vuelve a entrar.')
    await expect(notice).not.toContainText('Revisa la conexión')
    await notice.getByRole('button', { name: 'Volver a entrar' }).click()
    await expect(page.getByLabel('Correo electrónico')).toBeVisible()
  })

  test.describe('en inglés', () => {
    test.use({ locale: 'en-US' })

    test('el aviso, «Close» y «Sign in again»', async ({ page }) => {
      await signInInEnglish(page, uniqueEmail())
      await page.route('**/rest/v1/task_rounds*', databaseError('PGRST303', 401))
      await taskInEnglish(page, 'Bathroom').getByRole('button', { name: 'Mark Bathroom as done' }).click()

      const notice = page.getByRole('dialog', { name: 'Bathroom', exact: true })
      await expect(notice).toContainText('It wasn’t saved: your session has expired. Sign in again.')
      await expect(notice.getByRole('button', { name: 'Close' })).toBeVisible()
      await expect(notice.getByRole('button', { name: 'Sign in again' })).toBeVisible()
    })
  })
})
