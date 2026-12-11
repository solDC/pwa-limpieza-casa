import { expect, test, type Locator, type Page } from '@playwright/test'
import {
  openTaskActions,
  returnToApp,
  signInInEnglish,
  signInWithTasksFrom,
  task,
  taskInEnglish,
  todayInMadrid,
} from './helpers/app'
import { cancelTask, deleteRounds } from './helpers/database'
import { uniqueEmail } from './helpers/mailbox'
import { historyEntry, openHistory } from './helpers/history'

// US-73 · «No la hice» y «Reactivar» con un icono en la tarjeta del histórico (#164)
//
// Necesitan Supabase en local (npx supabase start): usan su buzón de pruebas. Qué entradas se
// pueden deshacer no cambia (US-63: tests/unit/domain/history.test.ts y
// us-63-history-undo-menu.spec.ts); lo que pasa al deshacer, en us-43-undo-round.spec.ts y
// us-32-cancel-task.spec.ts.

// El verde de la app (src/styles.css).
const GREEN = 'rgb(73, 104, 79)'

const history = (page: Page) => page.getByRole('region', { name: /^(Histórico|History)$/ })

/** La confirmación de «No la hice» o «No la salté», dentro de la tarjeta. */
const confirmation = (entry: Locator) => entry.getByRole('form')

/** Marca Baño como hecha hoy y cancela Cristales y espejos (desde otro dispositivo). */
async function doneAndCancelled(page: Page) {
  const email = await signInWithTasksFrom(page, 30)
  await task(page, 'Baño').getByRole('button', { name: 'Marcar Baño como hecha' }).click()
  await expect(task(page, 'Baño')).toContainText('· En 3 días')
  await cancelTask(email, 'Cristales y espejos')
  await openHistory(page)
  const today = todayInMadrid()
  return { done: historyEntry(page, today, 'Baño'), cancelled: historyEntry(page, today, 'Cristales y espejos') }
}

/** El dibujo del icono de un botón, para comparar dos iconos. */
function iconPath(button: Locator) {
  return button.locator('svg path').getAttribute('d')
}

test.describe('US-73 · «No la hice» y «Reactivar» con un icono en la tarjeta del histórico', () => {
  test('en lugar del menú de tres puntos, un icono verde en su sitio: la flecha de deshacer para «No la hice» y una flecha en círculo para «Reactivar»', async ({
    page,
  }) => {
    const { done, cancelled } = await doneAndCancelled(page)
    // Ningún menú de tres puntos en el histórico.
    await expect(history(page).getByRole('button', { name: /^Acciones de/ })).toHaveCount(0)

    const notDone = done.getByRole('button', { name: 'No la hice: Baño', exact: true })
    const reactivate = cancelled.getByRole('button', { name: 'Reactivar: Cristales y espejos', exact: true })
    await expect(notDone).toBeVisible()
    await expect(reactivate).toBeVisible()
    await expect(done.getByRole('button', { name: /^Reactivar/ })).toHaveCount(0)
    await expect(cancelled.getByRole('button', { name: /^No la hice/ })).toHaveCount(0)
    // Solo el icono, sin texto, en verde, y distinto en cada una.
    await expect(notDone).toHaveText('')
    await expect(reactivate).toHaveText('')
    await expect(notDone).toHaveCSS('color', GREEN)
    await expect(reactivate).toHaveCSS('color', GREEN)
    expect(await iconPath(notDone)).not.toBe(await iconPath(reactivate))

    // Donde estaban los tres puntos: arriba a la derecha, a la altura del nombre, con un área
    // para pulsar de al menos 44 × 44.
    for (const [entry, button, name] of [
      [done, notDone, 'Baño'],
      [cancelled, reactivate, 'Cristales y espejos'],
    ] as const) {
      const card = (await entry.boundingBox())!
      const box = (await button.boundingBox())!
      const title = (await entry.getByText(name, { exact: true }).boundingBox())!
      expect(box.width).toBeGreaterThanOrEqual(44)
      expect(box.height).toBeGreaterThanOrEqual(44)
      expect(card.x + card.width - (box.x + box.width)).toBeLessThan(16)
      expect(Math.abs(box.y + box.height / 2 - (title.y + title.height / 2))).toBeLessThan(6)
    }

    // Lo que no se puede deshacer (una vuelta no completada) no tiene icono.
    const notCompleted = history(page).getByRole('listitem').filter({ hasText: 'No completada' }).first()
    await expect(notCompleted).toBeVisible()
    await expect(notCompleted.getByRole('button', { name: /^(No la hice|No la salté|Reactivar)/ })).toHaveCount(0)
  })

  test('cada icono se llama como antes para el lector de pantalla, y en el ordenador ese texto sale al pasar el ratón', async ({
    page,
  }) => {
    const { done, cancelled } = await doneAndCancelled(page)
    await expect(done.getByRole('button', { name: 'No la hice: Baño', exact: true })).toHaveAttribute('title', 'No la hice')
    await expect(cancelled.getByRole('button', { name: 'Reactivar: Cristales y espejos', exact: true })).toHaveAttribute(
      'title',
      'Reactivar',
    )
  })

  test('«No la hice» pide confirmación en la tarjeta, con el foco en «Cancelar»: «Cancelar» no cambia nada y «Deshacer» (verde, no rojo) la deshace', async ({
    page,
  }) => {
    const { done } = await doneAndCancelled(page)
    const notDone = done.getByRole('button', { name: 'No la hice: Baño', exact: true })

    await notDone.click()
    await expect(confirmation(done)).toContainText('¿Quieres deshacer esta tarea?')
    await expect(confirmation(done)).toContainText('Volverá a salir como pendiente en "Qué toca".')
    await expect(confirmation(done).getByRole('button', { name: 'Cancelar', exact: true })).toBeFocused()
    // «Deshacer» es el botón principal, verde: deshacer se puede revertir, no es una acción peligrosa.
    await expect(confirmation(done).getByRole('button', { name: 'Deshacer', exact: true })).toHaveCSS(
      'background-color',
      'rgb(73, 104, 79)',
    )
    await confirmation(done).getByRole('button', { name: 'Cancelar', exact: true }).click()
    await expect(confirmation(done)).toHaveCount(0)
    await expect(done).toContainText('Completada')
    await expect(notDone).toBeFocused()

    await notDone.click()
    await confirmation(done).getByRole('button', { name: 'Deshacer', exact: true }).click()
    await expect(historyEntry(page, todayInMadrid(), 'Baño')).toHaveCount(0)
    await page.getByRole('button', { name: 'Qué toca' }).click()
    await expect(task(page, 'Baño')).toContainText('de retraso')
  })

  test('el icono dice si la confirmación está abierta: pulsarlo otra vez la cierra, y abrir otra cierra la primera', async ({
    page,
  }) => {
    await signInWithTasksFrom(page, 30)
    for (const name of ['Baño', 'Cepillar suelo']) await task(page, name).getByRole('button', { name: `Marcar ${name} como hecha` }).click()
    await expect(task(page, 'Cepillar suelo')).toHaveCount(0)
    await expect(task(page, 'Baño')).toContainText('· En 3 días')
    await openHistory(page)
    const today = todayInMadrid()
    const bathroom = historyEntry(page, today, 'Baño')
    const floor = historyEntry(page, today, 'Cepillar suelo')
    const bathroomIcon = bathroom.getByRole('button', { name: 'No la hice: Baño', exact: true })
    const floorIcon = floor.getByRole('button', { name: 'No la hice: Cepillar suelo', exact: true })

    await expect(bathroomIcon).toHaveAttribute('aria-expanded', 'false')
    await bathroomIcon.click()
    await expect(bathroomIcon).toHaveAttribute('aria-expanded', 'true')
    await expect(confirmation(bathroom)).toBeVisible()
    await bathroomIcon.click()
    await expect(confirmation(bathroom)).toHaveCount(0)
    await expect(bathroomIcon).toHaveAttribute('aria-expanded', 'false')

    await bathroomIcon.click()
    await floorIcon.click()
    await expect(confirmation(bathroom)).toHaveCount(0)
    await expect(bathroomIcon).toHaveAttribute('aria-expanded', 'false')
    await expect(confirmation(floor)).toBeVisible()
    await expect(floorIcon).toHaveAttribute('aria-expanded', 'true')
    // Nada deshecho.
    await expect(bathroom).toContainText('Completada')
  })

  test('si la entrada ya no se puede deshacer al ponerse al día (deshecha en otro dispositivo), la confirmación se cierra y el foco va al título', async ({
    page,
  }) => {
    const email = await signInWithTasksFrom(page, 30)
    await task(page, 'Baño').getByRole('button', { name: 'Marcar Baño como hecha' }).click()
    await expect(task(page, 'Baño')).toContainText('· En 3 días')
    await openHistory(page)
    const entry = historyEntry(page, todayInMadrid(), 'Baño')
    await entry.getByRole('button', { name: 'No la hice: Baño', exact: true }).click()
    await expect(confirmation(entry)).toBeVisible()

    await deleteRounds(email, 'Baño')
    await returnToApp(page)
    await expect(historyEntry(page, todayInMadrid(), 'Baño')).toHaveCount(0)
    await expect(page.getByRole('form')).toHaveCount(0)
    await expect(page.getByRole('heading', { level: 2, name: 'Histórico' })).toBeFocused()
  })

  test('«No la salté» también pide confirmación: «¿Quieres deshacer el salto?»', async ({ page }) => {
    await signInWithTasksFrom(page, 30)
    await openTaskActions(task(page, 'Baño'))
    await page.getByRole('button', { name: 'Saltar esta vez: Baño' }).click()
    await page.getByRole('form', { name: 'Saltar Baño' }).getByRole('button', { name: 'Saltar', exact: true }).click()
    await expect(task(page, 'Baño')).toContainText('· En 3 días')
    await openHistory(page)

    const skipped = historyEntry(page, todayInMadrid(), 'Baño')
    await skipped.getByRole('button', { name: 'No la salté: Baño', exact: true }).click()
    await expect(confirmation(skipped)).toContainText('¿Quieres deshacer el salto?')
    await expect(confirmation(skipped).getByRole('button', { name: 'Cancelar', exact: true })).toBeFocused()
    await confirmation(skipped).getByRole('button', { name: 'Deshacer', exact: true }).click()
    await expect(historyEntry(page, todayInMadrid(), 'Baño')).toHaveCount(0)
  })

  test('«Reactivar» se hace al pulsar, sin confirmación', async ({ page }) => {
    const { cancelled } = await doneAndCancelled(page)
    await cancelled.getByRole('button', { name: 'Reactivar: Cristales y espejos', exact: true }).click()
    await expect(historyEntry(page, todayInMadrid(), 'Cristales y espejos')).toHaveCount(0)
    await page.getByRole('button', { name: 'Qué toca' }).click()
    await expect(task(page, 'Cristales y espejos')).toBeVisible()
  })

  test('si falla, el aviso sale en la tarjeta, con el foco en su icono', async ({ page }) => {
    const { done } = await doneAndCancelled(page)
    await page.route('**/rest/v1/rpc/undo_round*', (route) => route.abort('internetdisconnected'))
    const notDone = done.getByRole('button', { name: 'No la hice: Baño', exact: true })
    await notDone.click()
    await confirmation(done).getByRole('button', { name: 'Deshacer', exact: true }).click()

    await expect(done.getByRole('alert')).toHaveText('No se ha podido guardar. Revisa la conexión e inténtalo de nuevo.')
    await expect(done).toContainText('Completada')
    await expect(notDone).toBeFocused()
  })

  test.describe('en inglés', () => {
    test.use({ locale: 'en-US' })

    test('«Not done» y «Reactivate», con la pregunta «Undo this task?»', async ({ page }) => {
      const email = uniqueEmail()
      await signInInEnglish(page, email)
      await taskInEnglish(page, 'Bathroom').getByRole('button', { name: 'Mark Bathroom as done' }).click()
      await expect(taskInEnglish(page, 'Bathroom')).toContainText('· In 3 days')
      await cancelTask(email, 'Cristales y espejos')
      await page.reload()
      await page.getByRole('button', { name: 'History' }).click()

      const notDone = history(page).getByRole('button', { name: 'Not done: Bathroom', exact: true })
      await expect(notDone).toHaveAttribute('title', 'Not done')
      await expect(history(page).getByRole('button', { name: 'Reactivate: Windows and mirrors', exact: true })).toHaveAttribute(
        'title',
        'Reactivate',
      )
      await notDone.click()
      const entry = history(page)
        .getByRole('listitem')
        .filter({ has: page.getByRole('button', { name: 'Not done: Bathroom', exact: true }) })
      await expect(confirmation(entry)).toContainText('Undo this task?')
      await expect(confirmation(entry)).toContainText('It will show as pending again in "What’s due".')
      await expect(confirmation(entry).getByRole('button', { name: 'Cancel', exact: true })).toBeFocused()
      await expect(confirmation(entry).getByRole('button', { name: 'Undo', exact: true })).toBeVisible()
    })
  })
})
