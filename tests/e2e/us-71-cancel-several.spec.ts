import { expect, test, type Locator, type Page } from '@playwright/test'
import { openTaskActions, returnToApp, signIn, signInInEnglish, task, taskNames, todayInMadrid, undoFromHistory } from './helpers/app'
import { addDays } from '../../src/domain/dates'
import { cancelTask, setAllTasksCreatedOn } from './helpers/database'
import { uniqueEmail } from './helpers/mailbox'

// US-71 · Cancelar varias tareas a la vez (#153)
//
// Necesitan Supabase en local (npx supabase start): usan su buzón de pruebas. Las reglas de
// la base de datos (todas o ninguna, otro hogar, ya canceladas), en
// tests/integration/cancel-tasks.test.ts.

// Los colores de src/styles.css: el verde suave y el verde de la app.
const SOFT_GREEN = 'rgb(229, 234, 223)'
const GREEN = 'rgb(73, 104, 79)'
const WHITE = 'rgb(255, 255, 255)'

const DEFAULT_TASKS = ['Superficies', 'Baño', 'Aspirar cosas de Cati', 'Cristales y espejos', 'Cepillar suelo', 'Limpiar juntas']

const minusButton = (page: Page) => page.getByRole('button', { name: 'Cancelar varias tareas', exact: true })
const addButton = (page: Page) => page.getByRole('button', { name: 'Añadir tarea', exact: true })
/** La lista del modo de selección. */
const selection = (page: Page) => page.getByRole('list', { name: 'Elige las tareas que quieres cancelar' })
/** La casilla de una tarea en el modo de selección. */
const choice = (page: Page, name: string) => selection(page).getByRole('checkbox', { name, exact: true })
/** La tarjeta (compacta) de una tarea en el modo de selección. */
const choiceCard = (page: Page, name: string) =>
  selection(page).getByRole('listitem').filter({ has: page.getByRole('checkbox', { name, exact: true }) })

/** Pulsa en el centro de lo que se ve (el círculo o el nombre), como haría alguien con el dedo. */
async function tapOn(page: Page, locator: Locator) {
  const box = (await locator.boundingBox())!
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
}
const backButton = (page: Page) => page.getByRole('button', { name: 'Volver', exact: true })
const cancelButton = (page: Page) => page.getByRole('button', { name: /^Cancelar tareas \(\d+\)$/ })
const confirmation = (page: Page) => page.getByRole('dialog')

async function openSelection(page: Page) {
  await minusButton(page).click()
  await expect(selection(page)).toBeVisible()
  // El foco entra en el modo: el «−» ya no está.
  await expect(page.getByRole('button', { name: 'Seleccionar todas' })).toBeFocused()
}

/** Elige esas tareas y pulsa «Cancelar tareas (N)». */
async function chooseAndCancel(page: Page, names: string[]) {
  await openSelection(page)
  for (const name of names) await choice(page, name).check()
  await cancelButton(page).click()
  await expect(confirmation(page)).toBeVisible()
}

async function boxOf(locator: Locator) {
  return (await locator.boundingBox())!
}

test.describe('US-71 · Cancelar varias tareas a la vez', () => {
  test('al lado del «+» sale otro botón redondo igual, con «−», que se llama «Cancelar varias tareas»', async ({ page }) => {
    await signIn(page, uniqueEmail())
    await expect(minusButton(page)).toBeVisible()
    await expect(minusButton(page)).toHaveText('')
    await expect(minusButton(page)).toHaveAttribute('title', 'Cancelar varias tareas')

    const plus = await boxOf(addButton(page))
    const minus = await boxOf(minusButton(page))
    expect(minus.width).toBeGreaterThanOrEqual(44)
    expect(minus.height).toBeGreaterThanOrEqual(44)
    // A la derecha del «+», en la misma línea.
    expect(minus.x).toBeGreaterThanOrEqual(plus.x + plus.width)
    expect(minus.y).toBe(plus.y)
    // Igual que el «+»: un círculo verde suave con el signo en verde.
    const circle = await minusButton(page).evaluate((element) => getComputedStyle(element, '::before').backgroundColor)
    expect(circle).toBe(SOFT_GREEN)
    await expect(minusButton(page)).toHaveCSS('color', GREEN)
  })

  test('en el modo de selección: cuántas hay elegidas y «Seleccionar todas»; tarjetas compactas con un círculo, que se eligen pulsando el círculo o la tarjeta', async ({
    page,
  }) => {
    await signIn(page, uniqueEmail())
    await openSelection(page)

    // En lugar de los botones, cuántas hay elegidas (ninguna al entrar) y «Seleccionar todas».
    await expect(addButton(page)).toHaveCount(0)
    await expect(minusButton(page)).toHaveCount(0)
    await expect(page.getByText('0 tareas seleccionadas')).toBeVisible()
    const header = await boxOf(page.getByText('0 tareas seleccionadas'))
    const selectAll = page.getByRole('button', { name: 'Seleccionar todas' })
    expect((await boxOf(selectAll)).x).toBeGreaterThan(header.x + header.width)

    // Las tarjetas, compactas: sin partes, círculos de marcar ni menú de tres puntos.
    await expect(selection(page).getByRole('checkbox')).toHaveCount(DEFAULT_TASKS.length)
    await expect(page.getByRole('list', { name: 'Tus tareas' })).toHaveCount(0)
    await expect(selection(page).getByRole('button')).toHaveCount(0)
    await expect(selection(page).getByRole('list', { name: 'Partes' })).toHaveCount(0)
    await expect(choiceCard(page, 'Baño')).toContainText('Cada 3 días desde la última vez')
    await expect(choiceCard(page, 'Baño').locator('.due-badge')).toBeVisible()
    // El círculo, a la izquierda del nombre.
    const circle = await boxOf(choiceCard(page, 'Baño').locator('.select-circle'))
    const name = await boxOf(choiceCard(page, 'Baño').getByText('Baño', { exact: true }))
    expect(circle.x + circle.width).toBeLessThanOrEqual(name.x)

    // Sin elegir: fondo blanco. Pulsando el círculo, se elige.
    await expect(choiceCard(page, 'Baño').locator('.select-card')).toHaveCSS('background-color', WHITE)
    await tapOn(page, choiceCard(page, 'Baño').locator('.select-circle'))
    await expect(choice(page, 'Baño')).toBeChecked()
    await expect(page.getByText('1 tarea seleccionada')).toBeVisible()
    // La elegida: el círculo verde con ✓, el fondo verde suave y el borde verde.
    await expect(choiceCard(page, 'Baño').locator('.select-card')).toHaveCSS('background-color', SOFT_GREEN)
    await expect(choiceCard(page, 'Baño').locator('.select-card')).toHaveCSS('border-color', GREEN)
    await expect(choiceCard(page, 'Baño').locator('.select-circle')).toHaveCSS('background-color', GREEN)
    await expect(choiceCard(page, 'Baño').locator('.select-circle svg')).toBeVisible()

    // Pulsando la tarjeta (su nombre), también.
    await tapOn(page, choiceCard(page, 'Cepillar suelo').getByText('Cepillar suelo', { exact: true }))
    await expect(choice(page, 'Cepillar suelo')).toBeChecked()
    await expect(page.getByText('2 tareas seleccionadas')).toBeVisible()
    // Y otra vez, se deja de elegir.
    await tapOn(page, choiceCard(page, 'Baño').getByText('Baño', { exact: true }))
    await expect(choice(page, 'Baño')).not.toBeChecked()
    await expect(page.getByText('1 tarea seleccionada')).toBeVisible()

    // «Seleccionar todas» las elige todas y pasa a «Deseleccionar todas».
    await selectAll.click()
    await expect(page.getByText('6 tareas seleccionadas')).toBeVisible()
    for (const taskName of DEFAULT_TASKS) await expect(choice(page, taskName)).toBeChecked()
    await page.getByRole('button', { name: 'Deseleccionar todas' }).click()
    await expect(page.getByText('0 tareas seleccionadas')).toBeVisible()
    await expect(page.getByRole('button', { name: 'Seleccionar todas' })).toBeVisible()
  })

  test('abajo, fijos y sin tapar la última tarjeta: «Volver», que sale sin cambiar nada, y «Cancelar tareas (N)», en rojo, desactivado sin ninguna elegida', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 360, height: 640 })
    await signIn(page, uniqueEmail())
    await openSelection(page)

    await expect(cancelButton(page)).toHaveText('Cancelar tareas (0)')
    await expect(cancelButton(page)).toBeDisabled()
    await choice(page, 'Baño').check()
    await choice(page, 'Limpiar juntas').check()
    await expect(cancelButton(page)).toHaveText('Cancelar tareas (2)')
    await expect(cancelButton(page)).toBeEnabled()
    await expect(cancelButton(page)).toHaveCSS('background-color', 'rgb(166, 61, 50)')

    // Fijos abajo al bajar por la lista; al llegar al final, la última tarjeta se ve entera.
    await page.mouse.wheel(0, 200)
    const actions = await boxOf(backButton(page))
    expect(actions.y + actions.height).toBeLessThanOrEqual(640)
    expect(actions.y + actions.height).toBeGreaterThan(560)
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight))
    const last = await boxOf(selection(page).getByRole('listitem').last())
    const bottom = await boxOf(backButton(page))
    expect(last.y + last.height).toBeLessThanOrEqual(bottom.y)

    // «Volver» sale del modo sin cancelar nada.
    await backButton(page).click()
    await expect(selection(page)).toHaveCount(0)
    await expect(taskNames(page)).toHaveCount(DEFAULT_TASKS.length)
    await expect(minusButton(page)).toBeFocused()
    await page.reload()
    await expect(taskNames(page)).toHaveCount(DEFAULT_TASKS.length)
  })

  test('pide confirmación; con «No» se sigue eligiendo; con «Sí» se cancelan (y solo esas), salen como «Canceladas» en el histórico y se pueden reactivar', async ({
    page,
  }) => {
    // Como en la US-70: creadas hace 30 días y sin las dos de fin de semana (canceladas ayer,
    // para que no salgan en «Hoy» del histórico), para que el resumen no dependa del día.
    const email = uniqueEmail()
    await signIn(page, email)
    await setAllTasksCreatedOn(email, addDays(todayInMadrid(), -30))
    await cancelTask(email, 'Superficies', 1)
    await cancelTask(email, 'Aspirar cosas de Cati', 1)
    await page.reload()
    await expect(page.locator('.due-summary')).toHaveText('2 retrasadas, 0 hoy, 2 futuras')
    await chooseAndCancel(page, ['Baño', 'Cristales y espejos'])

    await expect(confirmation(page)).toContainText('¿Cancelar las 2 tareas seleccionadas?')
    await expect(confirmation(page)).toContainText('Dejarán de salir en «Qué toca». Lo que ya hiciste sigue en el histórico.')
    await expect(confirmation(page).getByRole('button', { name: 'No' })).toBeFocused()

    // «No»: se sigue en el modo, con las mismas elegidas.
    await confirmation(page).getByRole('button', { name: 'No' }).click()
    await expect(confirmation(page)).toBeHidden()
    await expect(choice(page, 'Baño')).toBeChecked()
    await expect(choice(page, 'Cristales y espejos')).toBeChecked()
    await expect(cancelButton(page)).toHaveText('Cancelar tareas (2)')

    // «Sí»: se cancelan y vuelve la lista de siempre, sin ellas; el resumen se pone al día.
    await cancelButton(page).click()
    await confirmation(page).getByRole('button', { name: 'Sí' }).click()
    await expect(selection(page)).toHaveCount(0)
    await expect(task(page, 'Baño')).toHaveCount(0)
    await expect(task(page, 'Cristales y espejos')).toHaveCount(0)
    await expect(taskNames(page)).toHaveCount(DEFAULT_TASKS.length - 4)
    await expect(addButton(page)).toBeVisible()
    await expect(page.locator('.due-summary')).toHaveText('0 retrasadas, 0 hoy, 2 futuras')
    await page.reload()
    await expect(taskNames(page)).toHaveCount(DEFAULT_TASKS.length - 4)
    await expect(task(page, 'Baño')).toHaveCount(0)

    // En el histórico, «Cancelada» para cada una, y se reactivan una a una.
    await page.getByRole('button', { name: 'Histórico' }).click()
    const cancelled = page.getByRole('region', { name: 'Hoy', exact: true }).getByRole('listitem').filter({ hasText: 'Cancelada' })
    await expect(cancelled).toHaveCount(2)
    await expect(cancelled.filter({ hasText: 'Baño' })).toBeVisible()
    await expect(cancelled.filter({ hasText: 'Cristales y espejos' })).toBeVisible()
    await undoFromHistory(page, 'Baño', 'Reactivar')
    await page.getByRole('button', { name: 'Qué toca' }).click()
    await expect(task(page, 'Baño')).toBeVisible()
    await expect(task(page, 'Cristales y espejos')).toHaveCount(0)
  })

  test('con una sola elegida, la pregunta va en singular', async ({ page }) => {
    await signIn(page, uniqueEmail())
    await chooseAndCancel(page, ['Baño'])
    await expect(confirmation(page)).toContainText('¿Cancelar la tarea seleccionada?')
    await expect(confirmation(page)).toContainText('Dejará de salir en «Qué toca».')
  })

  test('un formulario abierto en una tarjeta sigue igual, con lo escrito, al entrar y salir del modo de selección', async ({
    page,
  }) => {
    await signIn(page, uniqueEmail())
    await openTaskActions(task(page, 'Baño'))
    await task(page, 'Baño').getByRole('button', { name: 'Cambiar nombre de Baño' }).click()
    const form = page.getByRole('form', { name: 'Nombre de Baño' })
    await form.getByLabel('Nombre de la tarea').fill('Baño grande')

    await openSelection(page)
    await expect(form).toBeHidden()
    await backButton(page).click()
    await expect(form.getByLabel('Nombre de la tarea')).toHaveValue('Baño grande')
  })

  test('si las tareas elegidas desaparecen con la confirmación abierta, se cierra, y el foco va a «Seleccionar todas»', async ({
    page,
  }) => {
    const email = uniqueEmail()
    await signIn(page, email)
    await chooseAndCancel(page, ['Baño'])
    // Cancelada en otro dispositivo: al volver a la app, la lista se pone al día (US-55).
    await cancelTask(email, 'Baño')
    await returnToApp(page)

    await expect(confirmation(page)).toBeHidden()
    await expect(choice(page, 'Baño')).toHaveCount(0)
    await expect(page.getByText('0 tareas seleccionadas')).toBeVisible()
    await expect(page.getByRole('button', { name: 'Seleccionar todas' })).toBeFocused()
  })

  test('si falla el guardado, no se cancela ninguna, lo dice y se sigue eligiendo con las mismas tareas', async ({ page }) => {
    await signIn(page, uniqueEmail())
    await chooseAndCancel(page, ['Baño', 'Limpiar juntas'])
    await page.route('**/rest/v1/rpc/cancel_tasks', (route) => route.abort())
    await confirmation(page).getByRole('button', { name: 'Sí' }).click()

    await expect(confirmation(page)).toContainText('No se ha podido guardar')
    await confirmation(page).getByRole('button', { name: 'No' }).click()
    await expect(selection(page)).toBeVisible()
    await expect(choice(page, 'Baño')).toBeChecked()
    await expect(choice(page, 'Limpiar juntas')).toBeChecked()
    await expect(page.getByText('2 tareas seleccionadas')).toBeVisible()

    await page.unroute('**/rest/v1/rpc/cancel_tasks')
    await page.reload()
    await expect(taskNames(page)).toHaveCount(DEFAULT_TASKS.length)
  })

  test('mientras se cancelan, atrás no sale del modo: si falla, se ve el fallo, y después atrás vuelve a salir', async ({ page }) => {
    await signIn(page, uniqueEmail())
    await chooseAndCancel(page, ['Baño'])
    let release = () => {}
    const answered = new Promise<void>((resolve) => (release = resolve))
    await page.route('**/rest/v1/rpc/cancel_tasks', async (route) => {
      await answered
      await route.abort()
    })
    await confirmation(page).getByRole('button', { name: 'Sí' }).click()
    await expect(confirmation(page).getByRole('button', { name: 'Cancelando…' })).toBeVisible()

    await page.goBack({ waitUntil: 'commit' })
    await expect(selection(page)).toBeVisible()
    release()
    await expect(confirmation(page)).toContainText('No se ha podido guardar')
    await confirmation(page).getByRole('button', { name: 'No' }).click()
    await expect(choice(page, 'Baño')).toBeChecked()

    // El paso de atrás ha vuelto: atrás sale del modo, sin salir de la app.
    await page.goBack({ waitUntil: 'commit' })
    await expect(selection(page)).toHaveCount(0)
    await expect(minusButton(page)).toBeVisible()
  })

  test('si la lista se queda vacía al ponerse al día (canceladas en otro dispositivo), se sale del modo', async ({ page }) => {
    const email = uniqueEmail()
    await signIn(page, email)
    await openSelection(page)
    for (const name of DEFAULT_TASKS) await cancelTask(email, name)
    await returnToApp(page)
    await expect(selection(page)).toHaveCount(0)
    await expect(backButton(page)).toHaveCount(0)
    await expect(minusButton(page)).toHaveCount(0)
    await expect(addButton(page)).toBeFocused()
  })

  test('el lector de pantalla dice de cada casilla el nombre, la frecuencia y cuándo toca, como se ve', async ({ page }) => {
    await signIn(page, uniqueEmail())
    await openSelection(page)
    const card = choiceCard(page, 'Baño')
    const frequency = (await card.locator('.task-frequency').innerText()).trim()
    const due = (await card.locator('.due').innerText()).trim()
    expect(frequency).not.toBe('')
    expect(due).not.toBe('')
    await expect(choice(page, 'Baño')).toHaveAccessibleDescription(`${frequency} ${due}`)
  })

  test('con el botón atrás, o al ir al histórico, se sale del modo sin cancelar nada', async ({ page }) => {
    await signIn(page, uniqueEmail())
    await openSelection(page)
    await choice(page, 'Baño').check()
    await page.goBack({ waitUntil: 'commit' })
    await expect(selection(page)).toHaveCount(0)
    await expect(task(page, 'Baño')).toBeVisible()
    // Sigue en la app: atrás solo ha cerrado el modo.
    await expect(minusButton(page)).toBeVisible()

    await openSelection(page)
    await page.getByRole('button', { name: 'Histórico' }).click()
    // El histórico se queda abierto: salir del modo no lo cierra.
    await expect(page.getByRole('heading', { level: 2, name: 'Histórico' })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Histórico' })).toHaveAttribute('aria-current', 'page')
    await page.getByRole('button', { name: 'Qué toca' }).click()
    await expect(selection(page)).toHaveCount(0)
    await expect(taskNames(page)).toHaveCount(DEFAULT_TASKS.length)
  })

  test.describe('en inglés', () => {
    test.use({ locale: 'en-US' })

    test('sale en el idioma elegido', async ({ page }) => {
      await signInInEnglish(page, uniqueEmail())
      const minus = page.getByRole('button', { name: 'Cancel several tasks', exact: true })
      await expect(minus).toHaveAttribute('title', 'Cancel several tasks')
      await minus.click()
      const list = page.getByRole('list', { name: 'Choose the tasks to cancel' })
      await expect(page.getByText('0 tasks selected')).toBeVisible()
      await list.getByRole('checkbox', { name: 'Bathroom', exact: true }).check()
      await expect(page.getByText('1 task selected')).toBeVisible()
      await page.getByRole('button', { name: 'Select all' }).click()
      await expect(page.getByRole('button', { name: 'Deselect all' })).toBeVisible()
      await page.getByRole('button', { name: 'Cancel tasks (6)' }).click()
      await expect(page.getByRole('dialog')).toContainText('Cancel the 6 selected tasks?')
      await expect(page.getByRole('dialog')).toContainText('They will no longer show in What’s due. What you already did stays in the history.')
      await page.getByRole('dialog').getByRole('button', { name: 'No' }).click()
      await page.getByRole('button', { name: 'Back', exact: true }).click()
      await expect(minus).toBeVisible()
    })
  })
})
