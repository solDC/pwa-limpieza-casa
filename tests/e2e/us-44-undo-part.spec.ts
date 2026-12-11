import { expect, test, type Page } from '@playwright/test'
import { addDays } from '../../src/domain/dates'
import {
  markPart,
  openTaskParts,
  partsToggle,
  saveErrorNotice,
  signIn,
  signInInEnglish,
  task,
  taskInEnglish,
  taskParts,
  todayInMadrid,
  undoPart,
} from './helpers/app'
import { setAllTasksCreatedOn } from './helpers/database'
import { uniqueEmail } from './helpers/mailbox'

// US-44 · Deshacer una parte marcada como hecha (#63)
//
// Necesitan Supabase en local (npx supabase start): usan su buzón de pruebas. Las tareas se
// crean hace un mes, para que la vuelta de fin de semana de Superficies esté en curso (se
// pueden marcar sus partes) cualquier día de la semana.

/** Entra con las tareas creadas hace un mes y marca esas partes de Superficies. */
async function signInWithDoneParts(page: Page, parts: string[]) {
  const email = uniqueEmail()
  await signIn(page, email)
  await setAllTasksCreatedOn(email, addDays(todayInMadrid(), -30))
  await page.reload()
  await openTaskParts(task(page, 'Superficies'))
  for (const part of parts) await markPart(page, 'Superficies', part).click()
  await expect(undoPart(page, 'Superficies', parts[parts.length - 1])).toBeVisible()
}

test.describe('US-44 · Deshacer una parte marcada como hecha', () => {
  test('una parte hecha de la vuelta en curso se puede deshacer', async ({ page }) => {
    await signInWithDoneParts(page, ['Cocina'])
    // US-65 · Con su círculo verde, sin texto.
    await expect(undoPart(page, 'Superficies', 'Cocina')).toHaveText('')
    await expect(taskParts(task(page, 'Superficies')).first()).toHaveText(/^Cocina 50 %\s*Hecha el .+$/)
    // Las que no están hechas, no: se marcan.
    await expect(undoPart(page, 'Superficies', 'Salón')).toHaveCount(0)
  })

  test('al deshacer, la parte vuelve a estar sin hacer y el progreso de la vuelta baja su peso', async ({ page }) => {
    await signInWithDoneParts(page, ['Cocina', 'Salón'])
    const surfaces = task(page, 'Superficies')
    await expect(partsToggle(surfaces)).toHaveAccessibleName(/ · 75 %$/)

    await undoPart(page, 'Superficies', 'Cocina').click()
    await expect(partsToggle(surfaces)).toHaveAccessibleName(/ · 25 %$/)
    await expect(markPart(page, 'Superficies', 'Cocina')).toBeVisible()
    // El foco no se pierde: se queda en su círculo, ahora para marcarla.
    await expect(markPart(page, 'Superficies', 'Cocina')).toBeFocused()
    await expect(undoPart(page, 'Superficies', 'Salón')).toBeVisible()

    await page.reload()
    await expect(partsToggle(surfaces)).toHaveAccessibleName(/ · 25 %$/)
    await openTaskParts(surfaces)
    await expect(markPart(page, 'Superficies', 'Cocina')).toBeVisible()
  })

  test('si falla el guardado, la app lo dice y la parte sigue como hecha', async ({ page }) => {
    await signInWithDoneParts(page, ['Cocina'])
    await page.route('**/rest/v1/rpc/undo_part_completion*', (route) => route.abort('internetdisconnected'))
    await undoPart(page, 'Superficies', 'Cocina').click()

    const surfaces = task(page, 'Superficies')
    await expect(saveErrorNotice(page, 'Superficies · Cocina')).toContainText('No se ha podido guardar. Revisa la conexión e inténtalo de nuevo.')
    await saveErrorNotice(page, 'Superficies · Cocina').getByRole('button', { name: 'Cerrar' }).click()
    await expect(partsToggle(surfaces)).toHaveAccessibleName(/ · 50 %$/)
    await expect(undoPart(page, 'Superficies', 'Cocina')).toBeVisible()
  })

  test('si en otro dispositivo ya se ha deshecho, la lista se pone al día', async ({ page, context }) => {
    await signInWithDoneParts(page, ['Cocina'])
    // En otra pestaña (otro dispositivo), se deshace primero.
    const other = await context.newPage()
    await other.goto('/')
    await openTaskParts(task(other, 'Superficies'))
    await task(other, 'Superficies').getByRole('button', { name: 'Deshacer Cocina' }).click()
    await expect(partsToggle(task(other, 'Superficies'))).toHaveAccessibleName(/ · 0 %$/)

    await undoPart(page, 'Superficies', 'Cocina').click()
    const surfaces = task(page, 'Superficies')
    await expect(saveErrorNotice(page, 'Superficies · Cocina')).toContainText('Las partes de esta tarea han cambiado en otro dispositivo. Revísalas y vuelve a intentarlo.')
    await saveErrorNotice(page, 'Superficies · Cocina').getByRole('button', { name: 'Cerrar' }).click()
    await expect(partsToggle(surfaces)).toHaveAccessibleName(/ · 0 %$/)
    await openTaskParts(surfaces)
    await expect(markPart(page, 'Superficies', 'Cocina')).toBeVisible()
  })

  test.describe('en inglés', () => {
    test.use({ locale: 'en-US' })

    test('el botón sale en inglés', async ({ page }) => {
      const email = uniqueEmail()
      await signInInEnglish(page, email)
      await setAllTasksCreatedOn(email, addDays(todayInMadrid(), -30))
      await page.reload()
      const surfaces = taskInEnglish(page, 'Surfaces')
      await openTaskParts(surfaces)
      await surfaces.getByRole('button', { name: 'Mark Kitchen in Surfaces as done' }).click()
      await expect(surfaces.getByRole('button', { name: 'Undo Kitchen' })).toBeVisible()
      await surfaces.getByRole('button', { name: 'Undo Kitchen' }).click()
      await expect(partsToggle(surfaces)).toHaveAccessibleName(/^Parts of Surfaces · 0 %$/)
    })
  })
})
