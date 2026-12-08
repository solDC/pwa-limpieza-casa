import { expect, test, type Page } from '@playwright/test'
import { addDays, dayOfWeek } from '../../src/domain/dates'
import { describeHistoryDay, describeWeekendDays } from '../../src/domain/history'
import {
  historyMenu,
  openTaskActions,
  signIn,
  signInInEnglish,
  task,
  taskActions,
  taskInEnglish,
  todayInMadrid,
  undoFromHistory,
} from './helpers/app'
import { setAllTasksCreatedOn } from './helpers/database'
import { dueOn } from './helpers/due'
import { uniqueEmail } from './helpers/mailbox'

// US-49 · Saltarse una vuelta (#72)
//
// Necesitan Supabase en local (npx supabase start): usan su buzón de pruebas.
// Cuándo se puede saltar y cuándo vuelve a tocar, con cada frecuencia, se prueba en
// tests/unit/domain/skip.test.ts; las reglas de la base de datos, en
// tests/integration/skip-round.test.ts.

function skipButton(page: Page, taskName: string) {
  return page.getByRole('button', { name: `Saltar esta vez: ${taskName}` })
}

function skipForm(page: Page, taskName: string) {
  return page.getByRole('form', { name: `Saltar ${taskName}` })
}

/** El sábado de la vuelta de fin de semana de hoy (hoy, si es sábado). */
function thisSaturday() {
  const today = todayInMadrid()
  return addDays(today, -((dayOfWeek(today) + 1) % 7))
}

/** Entra con las tareas por defecto creadas hace un mes: así ya tocan, o van con retraso. */
async function signInWithOldTasks(page: Page) {
  const email = uniqueEmail()
  await signIn(page, email)
  await setAllTasksCreatedOn(email, addDays(todayInMadrid(), -30))
  await page.reload()
  await expect(task(page, 'Superficies')).toBeVisible()
  return email
}

/** Abre «Saltar esta vez» en el menú de la tarea y confirma. */
async function skip(page: Page, taskName: string) {
  await openTaskActions(task(page, taskName))
  await skipButton(page, taskName).click()
  await skipForm(page, taskName).getByRole('button', { name: 'Saltar', exact: true }).click()
  await expect(skipForm(page, taskName)).toHaveCount(0)
}

/** La etiqueta de cuándo toca de una tarea (y cuándo tocaba), para comprobar que no cambia. */
async function dueText(page: Page, taskName: string): Promise<string> {
  const due = task(page, taskName).locator('.due')
  await expect(due).not.toBeEmpty()
  return (await due.textContent()) ?? ''
}

async function openHistory(page: Page) {
  await page.getByRole('button', { name: 'Histórico' }).click()
  await expect(page.getByRole('heading', { level: 2, name: 'Histórico' })).toBeVisible()
}

test.describe('US-49 · Saltarse una vuelta', () => {
  test('una tarea que toca o va con retraso tiene «Saltar esta vez» en su menú, que pide confirmación', async ({ page }) => {
    await signInWithOldTasks(page)
    const surfaces = task(page, 'Superficies')
    // El sábado y el domingo toca este finde; de lunes a viernes va con retraso (el finde pasado).
    await expect(surfaces).toContainText(
      [0, 6].includes(dayOfWeek(todayInMadrid())) ? 'Toca este finde' : 'de retraso',
    )
    const due = await dueText(page, 'Superficies')
    await openTaskActions(surfaces)
    await expect(skipButton(page, 'Superficies')).toHaveText('Saltar esta vez')
    await skipButton(page, 'Superficies').click()

    // Dice cuándo vuelve a tocar, con el foco en «No».
    const form = skipForm(page, 'Superficies')
    const nextWeekend = describeWeekendDays(addDays(thisSaturday(), 7), 'es').replace('Finde', 'finde')
    await expect(form).toContainText(`¿Saltar «Superficies» esta vez? Volverá a tocar: ${nextWeekend}.`)
    await expect(form.getByRole('button', { name: 'No' })).toBeFocused()
    // Con «No», se queda como estaba.
    await form.getByRole('button', { name: 'No' }).click()
    await expect(form).toHaveCount(0)
    expect(await dueText(page, 'Superficies')).toBe(due)
    await expect(taskActions(surfaces)).toBeFocused()
  })

  test('en el menú, primero lo que se hace con la vuelta de ahora y, aparte, lo que cambia la tarea', async ({ page }) => {
    await signInWithOldTasks(page)
    // Baño va con retraso: se puede marcar en otro día y saltar.
    await openTaskActions(task(page, 'Baño'))
    await expect(task(page, 'Baño').locator('.action-menu').getByRole('button')).toHaveText([
      'Marcar en otro día',
      'Saltar esta vez',
      'Cambiar fecha',
      'Cambiar frecuencia',
      'Cambiar nombre',
      'Añadir partes',
      'Cancelar tarea',
    ])
  })

  test('al saltarla, muestra cuándo vuelve a tocar, como si se hubiera hecho; una puntual no se puede saltar', async ({
    page,
  }) => {
    await signInWithOldTasks(page)
    await skip(page, 'Superficies')
    const surfaces = task(page, 'Superficies')
    await expect(surfaces).not.toContainText('de retraso')
    await expect(surfaces).toContainText('Finde del')
    // Ya no se puede saltar otra vez: la vuelta siguiente aún no toca.
    await openTaskActions(surfaces)
    await expect(skipButton(page, 'Superficies')).toHaveCount(0)
    await page.keyboard.press('Escape')
    // También al volver a cargar.
    await page.reload()
    await expect(task(page, 'Superficies')).toContainText('Finde del')

    // Una puntual, ni con retraso.
    await openTaskActions(task(page, 'Cepillar suelo'))
    await expect(page.getByRole('button', { name: 'Cancelar tarea: Cepillar suelo' })).toBeVisible()
    await expect(skipButton(page, 'Cepillar suelo')).toHaveCount(0)
  })

  test('en las de cada N días, la siguiente se cuenta desde el día en que se salta', async ({ page }) => {
    await signInWithOldTasks(page)
    // Baño, cada 3 días, va con retraso: saltada hoy, toca dentro de 3 días.
    await expect(task(page, 'Baño')).toContainText('de retraso')
    await skip(page, 'Baño')
    await expect(task(page, 'Baño')).toContainText(dueOn(addDays(todayInMadrid(), 3)))
  })

  test('si falla el guardado, la app lo dice y la tarea sigue como estaba', async ({ page }) => {
    await signInWithOldTasks(page)
    await page.route('**/rest/v1/rpc/skip_round*', (route) => route.abort('internetdisconnected'))
    await openTaskActions(task(page, 'Baño'))
    await skipButton(page, 'Baño').click()
    const form = skipForm(page, 'Baño')
    await form.getByRole('button', { name: 'Saltar', exact: true }).click()
    await expect(form.getByRole('alert')).toHaveText('No se ha podido guardar. Revisa la conexión e inténtalo de nuevo.')
    await expect(task(page, 'Baño')).toContainText('de retraso')
    // #148 · El foco no se pierde: vuelve al botón pulsado, para reintentarlo.
    await expect(form.getByRole('button', { name: 'Saltar', exact: true })).toBeFocused()
  })

  test('en el histórico, la vuelta sale como «Saltada», no como «No completada»; y se puede deshacer con «No la salté»', async ({
    page,
  }) => {
    await signInWithOldTasks(page)
    const due = await dueText(page, 'Superficies')
    await skip(page, 'Superficies')
    await openHistory(page)

    const today = todayInMadrid()
    const entry = page
      .getByRole('region', { name: describeHistoryDay(today, today, 'es'), exact: true })
      .getByRole('listitem')
      .filter({ hasText: 'Superficies' })
    await expect(entry).toContainText('Saltada')
    await expect(entry).toContainText(describeWeekendDays(thisSaturday(), 'es'))
    await expect(entry).not.toContainText('No completada')

    await undoFromHistory(page, 'Superficies', 'No la salté')
    await expect(entry).toHaveCount(0)
    // Vuelve a estar como antes de saltarla.
    await page.getByRole('button', { name: 'Qué toca' }).click()
    await expect(task(page, 'Superficies').locator('.due')).toHaveText(due)
  })

  test.describe('en inglés', () => {
    test.use({ locale: 'en-US' })

    test('«Skip this time», «Skipped» y «Not skipped»', async ({ page }) => {
      const email = uniqueEmail()
      await signInInEnglish(page, email)
      await setAllTasksCreatedOn(email, addDays(todayInMadrid(), -30))
      await page.reload()
      const bathroom = taskInEnglish(page, 'Bathroom')
      await openTaskActions(bathroom)
      await page.getByRole('button', { name: 'Skip this time: Bathroom' }).click()
      const form = page.getByRole('form', { name: 'Skip Bathroom' })
      await expect(form).toContainText('Skip “Bathroom” this time? It will be due again:')
      await form.getByRole('button', { name: 'Skip', exact: true }).click()
      await expect(bathroom).toContainText('· In 3 days')

      await page.getByRole('button', { name: 'History' }).click()
      await expect(page.getByRole('listitem').filter({ hasText: 'Bathroom' })).toContainText('Skipped')
      await historyMenu(page, 'Bathroom').click()
      await expect(page.getByRole('button', { name: 'Not skipped: Bathroom' })).toHaveText('Not skipped')
    })
  })
})
