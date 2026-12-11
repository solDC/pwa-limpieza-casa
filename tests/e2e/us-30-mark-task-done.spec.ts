import { expect, test, type Page } from '@playwright/test'
import { addDays, dayOfWeek, formatDayMonth } from '../../src/domain/dates'
import { openTaskParts, saveErrorNotice, signIn, task, todayInMadrid } from './helpers/app'
import { setAllTasksCreatedOn } from './helpers/database'
import { dueOn, dueWeekend } from './helpers/due'
import { uniqueEmail } from './helpers/mailbox'

// US-30 · Marcar una tarea como hecha (#39)
//
// Necesitan Supabase en local (npx supabase start): usan su buzón de pruebas.
//
// El día en que se hace lo apunta la base de datos (hoy en Madrid), así que estas pruebas
// usan el reloj de verdad, sin fijarlo, y calculan las fechas esperadas a partir de hoy.
// Que la app no pueda elegir ese día se prueba en tests/integration/task-rounds.test.ts.

// Las tareas con partes (como Superficies) se marcan enteras con «Marcar todo como hecho»
// (US-39, tests/e2e/us-39-mark-part-done.spec.ts).
function markDone(page: Page, name: string) {
  return task(page, name).getByRole('button', {
    name: name === 'Superficies' ? 'Marcar todo como hecho: Superficies' : `Marcar ${name} como hecha`,
  })
}

test.describe('US-30 · Marcar una tarea como hecha', () => {
  test('una tarea de fin de semana hecha pasa al finde siguiente, también al volver a entrar', async ({
    page,
  }) => {
    const email = uniqueEmail()
    await signIn(page, email)
    // Creada hace un mes: si fuera de hoy y hoy es entre semana, su primera vuelta sería el
    // sábado siguiente y aún no se podría marcar (US-48).
    await setAllTasksCreatedOn(email, addDays(todayInMadrid(), -30))
    await page.reload()
    const saturday = addDays(todayInMadrid(), -((dayOfWeek(todayInMadrid()) + 1) % 7))
    // Usa el reloj de verdad: el sábado y el domingo dice «Toca este finde» y de lunes a
    // viernes, «N días de retraso» y «Tocaba el finde del…» (US-29 y US-64).
    await expect(task(page, 'Superficies')).toContainText(
      [0, 6].includes(dayOfWeek(todayInMadrid()))
        ? 'Toca este finde'
        : `Tocaba el finde del ${formatDayMonth(saturday, 'es')}`,
    )

    await openTaskParts(task(page, 'Superficies'))
    await markDone(page, 'Superficies').click()

    const next = dueWeekend(addDays(saturday, 7))
    await expect(task(page, 'Superficies')).toContainText(next)
    // La vuelta de este finde ya está hecha: hasta el sábado no hay otra que marcar.
    await expect(markDone(page, 'Superficies')).toHaveCount(0)

    await page.reload()
    await expect(task(page, 'Superficies')).toContainText(next)
  })

  test('una tarea de cada N días vuelve a tocar N días después del día en que la marco', async ({
    page,
  }) => {
    await signIn(page, uniqueEmail())
    await expect(task(page, 'Cristales y espejos')).toContainText('Toca hoy')

    await markDone(page, 'Cristales y espejos').click()

    const next = dueOn(addDays(todayInMadrid(), 30))
    await expect(task(page, 'Cristales y espejos')).toContainText(next)
    // Ya está hecha hoy: no se puede marcar otra vez el mismo día.
    await expect(markDone(page, 'Cristales y espejos')).toHaveCount(0)
    await page.reload()
    await expect(task(page, 'Cristales y espejos')).toContainText(next)
  })

  test('una tarea puntual hecha desaparece', async ({ page }) => {
    await signIn(page, uniqueEmail())
    await expect(task(page, 'Cepillar suelo')).toBeVisible()

    await markDone(page, 'Cepillar suelo').click()

    await expect(task(page, 'Cepillar suelo')).toHaveCount(0)
    await expect(task(page, 'Limpiar juntas')).toBeVisible()
    await page.reload()
    await expect(task(page, 'Limpiar juntas')).toBeVisible()
    await expect(task(page, 'Cepillar suelo')).toHaveCount(0)
  })

  test('al desaparecer la puntual, el foco pasa a la tarea siguiente', async ({ page }) => {
    await signIn(page, uniqueEmail())
    // Cepillar suelo va justo antes de Limpiar juntas (las dos, puntuales sin fecha).
    await markDone(page, 'Cepillar suelo').focus()
    await page.keyboard.press('Enter')

    await expect(task(page, 'Cepillar suelo')).toHaveCount(0)
    await expect(task(page, 'Limpiar juntas').getByRole('heading', { name: 'Limpiar juntas' })).toBeFocused()
  })

  test('si falla el guardado, la app lo dice y la tarea no se muestra como hecha', async ({ page }) => {
    await signIn(page, uniqueEmail())
    await expect(task(page, 'Baño')).toContainText('Toca hoy')

    // Sin conexión con Supabase al guardar.
    await page.route('**/rest/v1/task_rounds*', (route) => route.abort('internetdisconnected'))
    await markDone(page, 'Baño').click()

    await expect(saveErrorNotice(page, 'Baño')).toContainText('No se ha podido guardar. Revisa la conexión e inténtalo de nuevo.')
    await saveErrorNotice(page, 'Baño').getByRole('button', { name: 'Cerrar' }).click()
    await expect(task(page, 'Baño')).toContainText('Toca hoy')
    await expect(markDone(page, 'Baño')).toBeEnabled()

    await page.unroute('**/rest/v1/task_rounds*')
    await page.reload()
    await expect(task(page, 'Baño')).toContainText('Toca hoy')
  })

  test('si Supabase da un error al guardar, la app lo dice y la tarea no se muestra como hecha', async ({
    page,
  }) => {
    await signIn(page, uniqueEmail())
    await expect(task(page, 'Baño')).toContainText('Toca hoy')

    await page.route('**/rest/v1/task_rounds*', (route) =>
      route.fulfill({
        status: 500,
        contentType: 'application/json',
        body: JSON.stringify({ code: 'XX000', message: 'Error interno', details: null, hint: null }),
      }),
    )
    await markDone(page, 'Baño').click()

    await expect(saveErrorNotice(page, 'Baño')).toContainText('No se ha podido guardar. Revisa la conexión e inténtalo de nuevo.')
    await saveErrorNotice(page, 'Baño').getByRole('button', { name: 'Cerrar' }).click()
    await expect(task(page, 'Baño')).toContainText('Toca hoy')
    await expect(markDone(page, 'Baño')).toBeEnabled()
  })

  // Dos dispositivos (aquí, dos pestañas) con la lista abierta: en el segundo, la tarea
  // todavía no sale como hecha.
  test('si ya se había marcado en otro dispositivo, la app lo dice y la muestra al día', async ({
    page,
    context,
  }) => {
    await signIn(page, uniqueEmail())
    const other = await context.newPage()
    await other.goto('/')
    await expect(task(other, 'Baño')).toContainText('Toca hoy')

    await markDone(page, 'Baño').click()
    const next = dueOn(addDays(todayInMadrid(), 3))
    await expect(task(page, 'Baño')).toContainText(next)

    await markDone(other, 'Baño').click()
    await expect(saveErrorNotice(other, 'Baño')).toContainText('Ya estaba marcada como hecha.')
    await saveErrorNotice(other, 'Baño').getByRole('button', { name: 'Cerrar' }).click()
    await expect(task(other, 'Baño')).toContainText(next)
    await expect(markDone(other, 'Baño')).toHaveCount(0)
  })

  // Regresión: si fallaba la recarga tras «Ya estaba marcada como hecha», la lista
  // entera desaparecía y solo quedaba el error.
  test('si ya se había marcado y no se puede recargar la lista, la lista se queda', async ({
    page,
    context,
  }) => {
    await signIn(page, uniqueEmail())
    const other = await context.newPage()
    await other.goto('/')
    await expect(task(other, 'Baño')).toContainText('Toca hoy')

    await markDone(page, 'Baño').click()
    await expect(markDone(page, 'Baño')).toHaveCount(0)

    // La recarga de la lista (tasks, no task_rounds) falla en el segundo dispositivo.
    // Con un error 500: sin conexión, supabase-js reintenta las lecturas durante 7 segundos.
    await other.route('**/rest/v1/tasks?*', (route) =>
      route.fulfill({ status: 500, contentType: 'application/json', body: '{"message":"error"}' }),
    )
    const reloaded = other.waitForResponse((response) => response.url().includes('/rest/v1/tasks?'))
    await markDone(other, 'Baño').click()
    await (await reloaded).finished()
    // Con la respuesta ya recibida, la app aún tiene que leerla y pintar la pantalla. Lo que
    // se comprueba es que algo NO pasa (que la lista no se cambie por el error), así que no hay
    // nada que esperar: se le da medio segundo, que le sobra, antes de comprobarlo.
    await other.waitForTimeout(500)

    await expect(saveErrorNotice(other, 'Baño')).toContainText('Ya estaba marcada como hecha.')
    await saveErrorNotice(other, 'Baño').getByRole('button', { name: 'Cerrar' }).click()
    await expect(other.getByText('No se han podido cargar tus tareas.')).toHaveCount(0)
    await expect(task(other, 'Cristales y espejos')).toBeVisible()
  })

  // Regresión: una recarga que salió antes de marcar otra tarea, y llega después,
  // volvía a mostrar esa otra tarea sin hacer.
  test('si una recarga llega tarde, no deshace lo que se ha marcado mientras tanto', async ({
    page,
    context,
  }) => {
    await signIn(page, uniqueEmail())
    const other = await context.newPage()
    await other.goto('/')
    await expect(task(other, 'Baño')).toContainText('Toca hoy')

    await markDone(page, 'Baño').click()
    await expect(markDone(page, 'Baño')).toHaveCount(0)

    // En el segundo dispositivo, la recarga de la lista se lee ya, pero llega cuando se suelte.
    let release = () => {}
    const released = new Promise<void>((resolve) => (release = resolve))
    let fetched = () => {}
    const listRead = new Promise<void>((resolve) => (fetched = resolve))
    await other.route('**/rest/v1/tasks?*', async (route) => {
      const response = await route.fetch()
      fetched()
      await released
      await route.fulfill({ response })
    })
    await markDone(other, 'Baño').click()
    await expect(saveErrorNotice(other, 'Baño')).toContainText('Ya estaba marcada como hecha.')
    await saveErrorNotice(other, 'Baño').getByRole('button', { name: 'Cerrar' }).click()
    // La lista retenida tiene que ser de antes de marcar Cristales.
    await listRead

    // Mientras tanto, marca otra tarea.
    await markDone(other, 'Cristales y espejos').click()
    const cristales = dueOn(addDays(todayInMadrid(), 30))
    await expect(task(other, 'Cristales y espejos')).toContainText(cristales)

    // Primero tiene que verse Baño al día: así se sabe que la recarga ya ha llegado.
    const reloaded = other.waitForResponse((response) => response.url().includes('/rest/v1/tasks?'))
    release()
    await reloaded

    await expect(task(other, 'Baño')).toContainText(dueOn(addDays(todayInMadrid(), 3)))
    await expect(task(other, 'Cristales y espejos')).toContainText(cristales)
    await expect(markDone(other, 'Cristales y espejos')).toHaveCount(0)
  })

  // La vuelta la calcula el móvil con su reloj; el día lo pone la base de datos.
  test('si la fecha del dispositivo no es la de hoy, la app lo dice', async ({ page }) => {
    const email = uniqueEmail()
    await page.clock.setFixedTime(new Date('2026-10-31T12:00:00+01:00')) // un sábado pasado
    await signIn(page, email)
    await setAllTasksCreatedOn(email, '2026-10-01')
    await page.reload()
    await expect(task(page, 'Superficies')).toContainText('Toca este finde')

    await openTaskParts(task(page, 'Superficies'))
    await markDone(page, 'Superficies').click()

    await expect(saveErrorNotice(page, 'Superficies')).toContainText('No se ha podido guardar: la fecha de este dispositivo no es la de hoy. Revisa la fecha y la hora.')
    await saveErrorNotice(page, 'Superficies').getByRole('button', { name: 'Cerrar' }).click()
    await expect(task(page, 'Superficies')).toContainText('Toca este finde')
  })
})
