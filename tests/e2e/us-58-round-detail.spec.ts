import { expect, test, type Locator } from '@playwright/test'
import { addDays, formatShortDate } from '../../src/domain/dates'
import { describeWeekendDays } from '../../src/domain/history-text'
import { openTaskActions, signInWithTasksFrom, task, todayInMadrid } from './helpers/app'
import {
  addPart,
  addPastPartCompletions,
  addPastRound,
  archivePart,
  movePartWeight,
  setTaskDueOn,
  setTaskNextDueOn,
} from './helpers/database'
import { historyEntry, openHistory, previousWeekend } from './helpers/history'

// US-58 · Detalle de cada vuelta en el histórico (#115)
//
// Necesitan Supabase en local (npx supabase start): usan su buzón de pruebas.
// Qué partes salen en cada vuelta y con qué nombre y peso, con todos los casos (cambios dentro
// de la vuelta, varios cambios, partes añadidas o quitadas…), se prueba en
// tests/unit/domain/history.test.ts; lo que guarda la base de datos, en
// tests/integration/round-detail.test.ts.

/** Abre el detalle de una vuelta y comprueba que estaba plegado. */
async function openDetail(entry: Locator, name: string | RegExp) {
  const toggle = entry.getByRole('button', { name })
  await expect(toggle).toHaveAttribute('aria-expanded', 'false')
  await expect(entry.getByText('Era para')).toBeHidden()
  await toggle.click()
  await expect(toggle).toHaveAttribute('aria-expanded', 'true')
}

/** Las partes del detalle de una vuelta, en su orden. */
function detailParts(entry: Locator) {
  return entry.getByRole('list', { name: 'Partes' }).getByRole('listitem')
}

test.describe('US-58 · Detalle de cada vuelta en el histórico', () => {
  test('una vuelta completada de fin de semana muestra su finde y el día en que se hizo', async ({ page }) => {
    const email = await signInWithTasksFrom(page, 30)
    const { saturday, friday } = previousWeekend()
    const sunday = addDays(saturday, 1)
    await addPastRound(email, 'Superficies', { startsOn: saturday, dueBy: friday, completedOn: sunday })
    await openHistory(page)

    const entry = historyEntry(page, sunday, 'Superficies')
    await expect(entry).toContainText('Completada')
    // El mismo botón que las partes de «Qué toca»: la barra con lo que se llevó.
    await openDetail(entry, 'Detalle de Superficies · 100 %')
    await expect(entry.getByRole('term')).toHaveText(['Era para', 'Hecha el'])
    await expect(entry.getByRole('definition')).toHaveText([
      describeWeekendDays(saturday, 'es'),
      formatShortDate(sunday, 'es'),
    ])
    await expect(detailParts(entry)).toHaveText([
      // Marcada entera sin guardar sus partes: no se sabe el día de cada una.
      /^Cocina 50 %\s*Hecha$/,
      /^Salón 25 %\s*Hecha$/,
      /^Dormitorio 25 %\s*Hecha$/,
    ])
  })

  test('una de cada N días y una puntual muestran su fecha, o «Sin fecha»; sin partes, solo la flecha', async ({
    page,
  }) => {
    const email = await signInWithTasksFrom(page, 30)
    const today = todayInMadrid()
    // Baño (cada 3 días) tocaba ayer; Cepillar suelo (puntual), hace dos días; Limpiar juntas
    // (puntual), sin fecha.
    await setTaskNextDueOn(email, 'Baño', addDays(today, -1))
    await setTaskDueOn(email, 'Cepillar suelo', addDays(today, -2))
    await page.reload()
    for (const name of ['Baño', 'Cepillar suelo', 'Limpiar juntas']) {
      await task(page, name).getByRole('button', { name: `Marcar ${name} como hecha` }).click()
      await expect(task(page, name).getByRole('button', { name: `Marcar ${name} como hecha` })).toBeHidden()
    }
    await openHistory(page)

    const expected = [
      ['Baño', formatShortDate(addDays(today, -1), 'es')],
      ['Cepillar suelo', formatShortDate(addDays(today, -2), 'es')],
      ['Limpiar juntas', 'Sin fecha'],
    ]
    for (const [name, due] of expected) {
      const entry = historyEntry(page, today, name!)
      await openDetail(entry, `Detalle de ${name}`)
      await expect(entry.getByRole('definition')).toHaveText([due!, formatShortDate(today, 'es')])
      await expect(entry.getByRole('list', { name: 'Partes' })).toHaveCount(0)
    }
  })

  test('una vuelta a medias muestra cada parte con su peso y si se hizo, con el nombre que tenía al acabar la vuelta', async ({
    page,
  }) => {
    const email = await signInWithTasksFrom(page, 30)
    // El finde pasado, solo la cocina (50 %).
    await addPastPartCompletions(email, 'Superficies', ['Cocina'], 1)
    // Hoy se renombra la cocina y se cambian los pesos de Salón y Dormitorio.
    await openTaskActions(task(page, 'Superficies'))
    await task(page, 'Superficies').getByRole('button', { name: 'Cambiar nombre de Superficies' }).click()
    const form = page.getByRole('form', { name: 'Nombre de Superficies' })
    await form.getByLabel('Parte 1').fill('Cocina y despensa')
    await form.getByRole('button', { name: 'Guardar' }).click()
    await expect(form).toHaveCount(0)
    await movePartWeight(email, 'Superficies', 'Salón', 'Dormitorio', 10)
    await openHistory(page)

    const entry = historyEntry(page, previousWeekend().friday, 'Superficies')
    await expect(entry).toContainText('Parcial')
    await openDetail(entry, 'Detalle de Superficies · 50 %')
    await expect(entry.getByRole('definition')).toHaveText([describeWeekendDays(previousWeekend().saturday, 'es')])
    await expect(detailParts(entry)).toHaveText([
      /^Cocina 50 %\s*Hecha el .+$/,
      /^Salón 25 %\s*Sin hacer$/,
      /^Dormitorio 25 %\s*Sin hacer$/,
    ])
  })

  test('las partes que se añaden o se quitan después no cambian lo que se ve de las vueltas pasadas', async ({
    page,
  }) => {
    const email = await signInWithTasksFrom(page, 30)
    await addPastPartCompletions(email, 'Superficies', ['Cocina'], 1)
    // Hoy se quita el salón (su peso pasa al dormitorio) y se añade la despensa.
    await archivePart(email, 'Superficies', 'Salón', 'Dormitorio')
    await addPart(email, 'Superficies', 'Despensa', 10, 'Cocina')
    await openHistory(page)

    const entry = historyEntry(page, previousWeekend().friday, 'Superficies')
    await openDetail(entry, 'Detalle de Superficies · 50 %')
    await expect(detailParts(entry)).toHaveText([
      /^Cocina 50 %\s*Hecha el .+$/,
      /^Salón 25 %\s*Sin hacer$/,
      /^Dormitorio 25 %\s*Sin hacer$/,
    ])
  })
})
