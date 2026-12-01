import { expect, test, type Page } from '@playwright/test'
import { addDays, dayOfWeek } from '../../src/domain/dates'
import { describeHistoryDay, describeWeekendDays } from '../../src/domain/history'
import { openTaskParts, newTaskForm, signIn, task, todayInMadrid } from './helpers/app'
import {
  addPastPartCompletions,
  addPastRound,
  changePartsDuringRound,
  setAllTasksCreatedOn,
} from './helpers/database'
import { uniqueEmail } from './helpers/mailbox'

// US-31 · Histórico de cada vuelta (#40)
//
// Necesitan Supabase en local (npx supabase start): usan su buzón de pruebas.
//
// El día lo apunta la base de datos (hoy en Madrid), así que usan el reloj de verdad. Qué
// vueltas salen y en qué día, con todos los casos (findes movidos, cada 15 días, a medias sin
// plazo…), se prueba en tests/unit/domain/history.test.ts.

/** El sábado de la vuelta de fin de semana anterior a la de hoy, y el viernes en que acabó. */
function previousWeekend() {
  const today = todayInMadrid()
  const saturday = addDays(today, -((dayOfWeek(today) + 1) % 7) - 7)
  return { saturday, friday: addDays(saturday, 6) }
}

/** El grupo de un día del histórico, por su título («Hoy», «Ayer», «Viernes 20 de noviembre»). */
function historyDay(page: Page, day: string) {
  return page.getByRole('region', { name: describeHistoryDay(day, todayInMadrid(), 'es'), exact: true })
}

/** Una vuelta del histórico, en el día en que sale, por el nombre de la tarea. */
function historyEntry(page: Page, day: string, taskName: string) {
  return historyDay(page, day).getByRole('listitem').filter({ hasText: taskName })
}

/** Los títulos de los días del histórico, en el orden en que salen. */
function dayHeadings(page: Page) {
  return page.getByRole('region', { name: 'Histórico', exact: true }).getByRole('heading', { level: 3 })
}

async function openHistory(page: Page) {
  await page.getByRole('button', { name: 'Histórico' }).click()
  await expect(page.getByRole('heading', { level: 2, name: 'Histórico' })).toBeVisible()
}

/** Entra con las tareas por defecto creadas hace `days` días: así ya tienen vueltas pasadas. */
async function signInWithTasksFrom(page: Page, days: number) {
  const email = uniqueEmail()
  await signIn(page, email)
  await setAllTasksCreatedOn(email, addDays(todayInMadrid(), -days))
  await page.reload()
  await expect(task(page, 'Superficies')).toBeVisible()
  return email
}

test.describe('US-31 · Histórico de cada vuelta', () => {
  test('las pestañas «Histórico» y «Qué toca» cambian la vista', async ({
    page,
  }) => {
    await signIn(page, uniqueEmail())
    await openHistory(page)
    await expect(page.getByRole('list', { name: 'Tus tareas' })).toBeHidden()
    // Con las tareas recién creadas, aún no hay nada.
    await expect(page.getByText('Aún no hay nada en el histórico.')).toBeVisible()

    await page.getByRole('button', { name: 'Qué toca' }).click()
    await expect(task(page, 'Superficies')).toBeVisible()
    await expect(page.getByRole('button', { name: 'Qué toca' })).toBeFocused()
  })

  test('al volver del histórico, sigue lo que estaba escribiendo en «Qué toca»', async ({ page }) => {
    await signIn(page, uniqueEmail())
    await page.getByRole('button', { name: 'Añadir tarea' }).click()
    await newTaskForm(page).getByLabel('Nombre').fill('Limpiar el horno')

    await openHistory(page)
    await page.getByRole('button', { name: 'Qué toca' }).click()

    await expect(newTaskForm(page).getByLabel('Nombre')).toHaveValue('Limpiar el horno')
  })

  test('lo que marco como hecho sale como completado, el día en que lo hice: también las puntuales, que desaparecen de la lista', async ({
    page,
  }) => {
    await signInWithTasksFrom(page, 30)
    await task(page, 'Baño').getByRole('button', { name: 'Marcar como hecha' }).click()
    await expect(task(page, 'Baño')).toContainText('Toca:')
    await openTaskParts(task(page, 'Superficies'))
    await task(page, 'Superficies').getByRole('button', { name: 'Marcar todo como hecho' }).click()
    await expect(task(page, 'Superficies').getByRole('button', { name: 'Marcar todo como hecho' })).toBeHidden()
    await task(page, 'Cepillar suelo').getByRole('button', { name: 'Marcar como hecha' }).click()
    await expect(task(page, 'Cepillar suelo')).toBeHidden()

    await openHistory(page)
    const today = todayInMadrid()
    await expect(dayHeadings(page).first()).toHaveText('Hoy')
    // (Cada una es la última vuelta de su tarea: se puede deshacer, US-43.)
    await expect(historyDay(page, today).getByRole('listitem')).toHaveText([
      // (Después, su detalle plegado, US-58.)
      /^Superficies\s*Completada\s*Deshacer/,
      /^Baño\s*Completada\s*Deshacer/,
      /^Cepillar suelo\s*Completada\s*Deshacer/,
    ])
  })

  test('una vuelta de fin de semana que pasa de su plazo sale como parcial, con su %, o como no completada, el viernes y con su finde', async ({
    page,
  }) => {
    const email = await signInWithTasksFrom(page, 30)
    // El finde pasado, solo la cocina (50 %) de Superficies.
    await addPastPartCompletions(email, 'Superficies', ['Cocina'], 1)
    await openHistory(page)

    const { saturday, friday } = previousWeekend()
    const partial = historyEntry(page, friday, 'Superficies')
    // El % sale en la barra de su detalle (US-58).
    await expect(partial).toContainText('Parcial')
    await expect(partial.getByRole('button', { name: 'Detalle de Superficies · 50 %' })).toBeVisible()
    await expect(partial).toContainText(describeWeekendDays(saturday, 'es'))

    // El finde anterior, nada.
    const notCompleted = historyEntry(page, addDays(friday, -7), 'Superficies')
    await expect(notCompleted).toContainText('No completada')
    await expect(notCompleted).toContainText(describeWeekendDays(addDays(saturday, -7), 'es'))

    // La vuelta en curso sigue en la lista, no en el histórico, aunque vaya con retraso.
    await expect(historyDay(page, addDays(friday, 7))).toBeHidden()
  })

  test('una vuelta a medias sale con el % que se veía en la lista al acabar: si se cambiaron los pesos, con los nuevos', async ({
    page,
  }) => {
    const email = await signInWithTasksFrom(page, 30)
    // El finde pasado: el sábado, la cocina (50 %); el domingo se cambian los pesos (Cocina
    // 10 %, Salón 80 %) y se hace el salón. En la lista se veía 90 %, no 130 %.
    const { saturday, friday } = previousWeekend()
    await addPastPartCompletions(email, 'Superficies', ['Cocina'], 1)
    await changePartsDuringRound(email, 'Superficies', saturday, addDays(saturday, 1), {
      Cocina: 10,
      Salón: 80,
      Dormitorio: 10,
    })
    await addPastPartCompletions(email, 'Superficies', ['Salón'], 1)
    await openHistory(page)

    await expect(historyEntry(page, friday, 'Superficies').getByRole('button', { name: 'Detalle de Superficies · 90 %' })).toBeVisible()
  })

  test('una parte hecha y quitada en esa misma vuelta ya no cuenta, como en la lista', async ({ page }) => {
    const email = await signInWithTasksFrom(page, 30)
    // El finde pasado: la cocina (50 %) y el salón (25 %); el domingo se quita la cocina, y el
    // salón pasa a 75 %. En la lista se veía 75 %.
    const { saturday, friday } = previousWeekend()
    await addPastPartCompletions(email, 'Superficies', ['Cocina', 'Salón'], 1)
    await changePartsDuringRound(email, 'Superficies', saturday, addDays(saturday, 1), {
      Cocina: null,
      Salón: 75,
      Dormitorio: 25,
    })
    await openHistory(page)

    await expect(historyEntry(page, friday, 'Superficies').getByRole('button', { name: 'Detalle de Superficies · 75 %' })).toBeVisible()
  })

  test('sale lo de las últimas 4 semanas, de lo más reciente a lo más antiguo, y «Ver más» carga 4 semanas más', async ({
    page,
  }) => {
    await signInWithTasksFrom(page, 60)
    await openHistory(page)

    const { friday } = previousWeekend()
    const today = todayInMadrid()
    // Los viernes de las vueltas de Superficies que no hice, de las últimas 4 semanas.
    const shown = [0, 1, 2, 3].map((week) => addDays(friday, -7 * week)).filter((day) => day > addDays(today, -28))
    await expect(dayHeadings(page)).toHaveText(
      shown.map((day) => describeHistoryDay(day, today, 'es')),
    )
    const older = addDays(shown[shown.length - 1], -7)
    await expect(historyDay(page, older)).toBeHidden()
    await expect(page.getByText('Últimas 4 semanas')).toBeVisible()

    await page.getByRole('button', { name: 'Ver más' }).click()
    await expect(historyEntry(page, older, 'Superficies')).toContainText('No completada')
    await expect(page.getByText('Últimas 8 semanas')).toBeVisible()
    await expect(dayHeadings(page).first()).toHaveText(
      describeHistoryDay(shown[0], today, 'es'),
    )
  })

  test('una vuelta de fin de semana hecha la semana anterior a las 4 semanas, con el viernes dentro, no sale como no completada', async ({
    page,
  }) => {
    const email = await signInWithTasksFrom(page, 60)
    // El primer día de las 4 semanas es hace 27 días. Una vuelta de Superficies empieza el
    // sábado anterior (de hace 28 a hace 33 días), se hace ese sábado y su viernes cae dentro.
    // (Si hoy es viernes, esa vuelta no existe: el viernes cae fuera y la prueba no lo distingue.)
    const today = todayInMadrid()
    const firstDay = addDays(today, -27)
    const saturday = addDays(addDays(firstDay, -1), -((dayOfWeek(addDays(firstDay, -1)) + 1) % 7))
    await addPastRound(email, 'Superficies', { startsOn: saturday, dueBy: addDays(saturday, 6), completedOn: saturday })
    await openHistory(page)
    // Que haya cargado, antes de comprobar lo que no sale.
    await expect(dayHeadings(page).first()).toBeVisible()

    await expect(historyDay(page, addDays(saturday, 6))).toBeHidden()
    await page.getByRole('button', { name: 'Ver más' }).click()
    await expect(historyEntry(page, saturday, 'Superficies')).toContainText('Completada')
    await expect(historyDay(page, saturday).getByRole('heading', { level: 3 })).toBeFocused()
  })

  test('si en las 4 semanas anteriores no hay nada, «Ver más» lo dice', async ({ page }) => {
    // Creadas hace 30 días: puede haber algo de antes de las 4 semanas, pero no hay nada.
    await signInWithTasksFrom(page, 30)
    await openHistory(page)

    await page.getByRole('button', { name: 'Ver más' }).click()
    await expect(page.getByRole('status')).toHaveText('Nada en las 4 semanas anteriores.')
    await expect(page.getByRole('button', { name: 'Ver más' })).toBeHidden()
    await expect(page.getByRole('heading', { level: 2, name: 'Histórico' })).toBeFocused()
  })

  test('al alternar las pestañas, «Qué toca» conserva lo que se escribía, el foco y la posición de la lista', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 645 })
    await signIn(page, uniqueEmail())
    const history = page.getByRole('button', { name: 'Histórico' })
    const due = page.getByRole('button', { name: 'Qué toca' })
    await page.getByRole('button', { name: 'Añadir tarea' }).click()
    const form = newTaskForm(page)
    await form.getByLabel('Puntual').check()
    const name = form.getByLabel('Nombre', { exact: true })
    await name.fill('Limpiar el horno')
    await page.evaluate(() => window.scrollTo(0, 180))
    const previous = await page.evaluate(() => window.scrollY)
    expect(previous).toBeGreaterThan(0)

    await history.click()
    await expect(page.getByRole('heading', { name: 'Histórico' })).toBeFocused()
    await history.click()
    await due.click()

    await expect(name).toHaveValue('Limpiar el horno')
    await expect(name).toBeFocused()
    expect(await page.evaluate(() => window.scrollY)).toBe(previous)
  })
})
