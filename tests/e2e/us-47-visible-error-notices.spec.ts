import { expect, test, type Page, type Route } from '@playwright/test'
import { addDays } from '../../src/domain/dates'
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
  return task(page, taskName).getByRole('button', { name: 'Marcar como hecha' })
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

/** Las 0:00:10 de ese día en Madrid (en diciembre, UTC+1). */
function justAfterMidnight(day: string) {
  return new Date(`${day}T00:00:10+01:00`)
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
    await signIn(page, uniqueEmail())
    await page.route('**/rest/v1/task_part_completions*', (route) => route.abort('internetdisconnected'))
    const surfaces = task(page, 'Superficies')
    await openTaskParts(surfaces)

    await surfaces.getByRole('button', { name: 'Marcar Cocina como hecha' }).click()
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
    const today = todayInMadrid()
    // El dispositivo, ayer a las 23:58: la lista es la de ayer.
    await page.clock.install({ time: new Date(`${addDays(today, -1)}T23:58:00+01:00`) })
    await signIn(page, uniqueEmail())
    // Baño se ha creado hoy: con la lista de ayer, toca mañana.
    await expect(task(page, 'Baño')).toContainText('Toca: mañana')

    // Pasa la medianoche justo antes de marcar (sin que la app lo haya visto aún), y la base
    // de datos rechaza la vuelta de ayer.
    await page.route('**/rest/v1/task_rounds*', databaseError('23514'))
    await page.clock.setSystemTime(justAfterMidnight(today))
    await markDone(page, 'Cepillar suelo').click()

    const notice = saveErrorNotice(page, 'Cepillar suelo')
    await expect(notice).toContainText('No se ha guardado: acaba de cambiar el día.')
    await expect(notice).not.toContainText('la fecha de este dispositivo')
    await notice.getByRole('button', { name: 'Cerrar' }).click()
    await expect(task(page, 'Baño')).toContainText('Toca: hoy')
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
      await taskInEnglish(page, 'Bathroom').getByRole('button', { name: 'Mark as done' }).click()

      const notice = page.getByRole('dialog', { name: 'Bathroom', exact: true })
      await expect(notice).toContainText('It wasn’t saved: your session has expired. Sign in again.')
      await expect(notice.getByRole('button', { name: 'Close' })).toBeVisible()
      await expect(notice.getByRole('button', { name: 'Sign in again' })).toBeVisible()
    })
  })
})
