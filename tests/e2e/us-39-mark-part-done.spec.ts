import { expect, test, type Page } from '@playwright/test'
import { addDays, capitalize, dayOfWeek, formatShortDate } from '../../src/domain/dates'
import { newTaskForm, openTaskParts, saveErrorNotice, signIn, signInInEnglish, task, taskInEnglish, taskParts, todayInMadrid } from './helpers/app'
import { addPastPartCompletions, setAllTasksCreatedOn } from './helpers/database'
import { dueOn, dueWeekend } from './helpers/due'
import { uniqueEmail } from './helpers/mailbox'

// US-39 · Marcar una parte como hecha (#57)
//
// Necesitan Supabase en local (npx supabase start): usan su buzón de pruebas.
//
// El día lo apunta la base de datos (hoy en Madrid), así que usan el reloj de verdad, como
// las de la US-30. El progreso se prueba también en tests/unit/domain/progress.test.ts, y
// que la base de datos termina la vuelta con la última parte (y que la app no elige el peso
// ni el día), en tests/integration/task-part-completions.test.ts.

function markPart(page: Page, taskName: string, part: string) {
  return task(page, taskName).getByRole('button', { name: `Marcar ${part} como hecha` })
}

/**
 * El día de una parte hecha hoy (US-59), debajo de su nombre, junto a su círculo verde con «✓»
 * (US-65); el lector de pantalla lo lee «Hecha el …».
 */
function doneMark(page: Page, taskName: string, part: string) {
  return taskParts(task(page, taskName))
    .filter({ hasText: part })
    .getByText(`Hecha el ${capitalize(formatShortDate(todayInMadrid(), 'es'))}`, { exact: true })
}

function markAll(page: Page, taskName: string) {
  return task(page, taskName).getByRole('button', { name: 'Marcar todo como hecho' })
}

/**
 * Entra con «Superficies» (Cocina 50 %, Salón 25 %, Dormitorio 25 %) en una vuelta que se
 * puede marcar: creada hace un mes, porque si fuera de hoy y hoy es entre semana, su primera
 * vuelta sería el sábado siguiente (US-48).
 */
async function signInWithSurfaces(page: Page) {
  const email = uniqueEmail()
  await signIn(page, email)
  await setAllTasksCreatedOn(email, addDays(todayInMadrid(), -30))
  await page.reload()
  await openTaskParts(task(page, 'Superficies'))
  await expect(markPart(page, 'Superficies', 'Cocina')).toBeVisible()
}

/** Añade una tarea con dos partes, Horno (60 %) y Nevera (40 %), con esa frecuencia. */
async function addTaskWithParts(page: Page, name: string, frequency: 'Puntual' | 'Cada N días desde la última vez') {
  await page.getByRole('button', { name: 'Añadir tarea' }).click()
  const form = newTaskForm(page)
  await form.getByLabel('Nombre').fill(name)
  await form.getByLabel(frequency).check()
  if (frequency !== 'Puntual') await form.getByLabel('Cada cuántos días').fill('7')
  for (const [index, part] of ['Horno', 'Nevera'].entries()) {
    await form.getByRole('button', { name: 'Añadir parte' }).click()
    await form.getByLabel(`Parte ${index + 1}`, { exact: true }).fill(part)
  }
  await form.getByLabel('Peso de la parte 1', { exact: true }).fill('60')
  await form.getByLabel('Peso de la parte 2', { exact: true }).fill('40')
  await form.getByRole('button', { name: 'Guardar tarea' }).click()
  await expect(task(page, name)).toBeVisible()
}

function nextWeekend() {
  const saturday = addDays(todayInMadrid(), -((dayOfWeek(todayInMadrid()) + 1) % 7))
  return dueWeekend(addDays(saturday, 7))
}

test.describe('US-39 · Marcar una parte como hecha', () => {
  test('marco cada parte por separado y veo lo que llevo de la vuelta, también al volver a entrar', async ({
    page,
  }) => {
    await signInWithSurfaces(page)
    const surfaces = task(page, 'Superficies')
    await expect(surfaces).toContainText('Llevas 0 %')

    await openTaskParts(task(page, 'Superficies'))
    await markPart(page, 'Superficies', 'Cocina').click()

    await expect(surfaces).toContainText('Llevas 50 %')
    await expect(taskParts(surfaces)).toContainText(['Cocina 50 %', 'Salón 25 %', 'Dormitorio 25 %'])
    // La parte hecha lo dice, el círculo verde con «✓» y el día (US-65), y ya no se puede marcar;
    // las otras, sí, con su círculo vacío.
    await expect(doneMark(page, 'Superficies', 'Cocina')).toBeVisible()
    await expect(markPart(page, 'Superficies', 'Cocina')).toHaveCount(0)
    await expect(markPart(page, 'Superficies', 'Salón')).toBeVisible()
    await expect(doneMark(page, 'Superficies', 'Salón')).toHaveCount(0)

    await page.reload()
    await expect(surfaces).toContainText('Llevas 50 %')
    await openTaskParts(task(page, 'Superficies'))
    await expect(doneMark(page, 'Superficies', 'Cocina')).toBeVisible()

    await markPart(page, 'Superficies', 'Dormitorio').click()
    await expect(surfaces).toContainText('Llevas 75 %')
  })

  test('al marcar todas las partes, la vuelta queda completada', async ({ page }) => {
    await signInWithSurfaces(page)
    const surfaces = task(page, 'Superficies')

    await openTaskParts(task(page, 'Superficies'))
    await markPart(page, 'Superficies', 'Cocina').click()
    await expect(surfaces).toContainText('Llevas 50 %')
    await markPart(page, 'Superficies', 'Salón').click()
    await expect(surfaces).toContainText('Llevas 75 %')
    await markPart(page, 'Superficies', 'Dormitorio').click()

    // Como al marcar una tarea entera (US-30): pasa al finde siguiente, que aún no se puede marcar.
    await expect(surfaces).toContainText(nextWeekend())
    // (Sí sale «Mover a otro finde», de la US-42.)
    await expect(surfaces.getByRole('button', { name: /^(Marcar|Hecha)/ })).toHaveCount(0)
    await expect(surfaces).not.toContainText('Llevas')
    // No dice que esté hecha: la tarjeta ya es la del finde siguiente, con sus partes sin hacer.
    // Los lectores de pantalla dicen cuándo vuelve a tocar.
    await expect(surfaces).not.toContainText('Tarea hecha')
    await expect(surfaces.locator('.due')).toHaveAttribute('aria-live', 'polite')
    await expect(taskParts(surfaces)).toHaveText(['Cocina 50 %', 'Salón 25 %', 'Dormitorio 25 %'])

    await page.reload()
    await expect(surfaces).toContainText(nextWeekend())
    // Con las partes desplegadas (si no, sus botones no se ven y la comprobación no valdría).
    await openTaskParts(surfaces)
    await expect(taskParts(surfaces)).toHaveText(['Cocina 50 %', 'Salón 25 %', 'Dormitorio 25 %'])
    await expect(surfaces.getByRole('button', { name: /^(Marcar|Hecha)/ })).toHaveCount(0)
  })

  test('con «Marcar todo como hecho» marco de una vez las partes que faltan', async ({ page }) => {
    await signInWithSurfaces(page)
    const surfaces = task(page, 'Superficies')
    await openTaskParts(task(page, 'Superficies'))
    await markPart(page, 'Superficies', 'Cocina').click()
    await expect(surfaces).toContainText('Llevas 50 %')

    await markAll(page, 'Superficies').click()

    await expect(surfaces).toContainText(nextWeekend())
    await page.reload()
    await expect(surfaces).toContainText(nextWeekend())
  })

  // Al marcar una parte, su botón desaparece: el foco no se pierde (teclado y VoiceOver).
  test('al marcar una parte, el foco pasa a la siguiente por hacer y, al terminar, al nombre de la tarea', async ({
    page,
  }) => {
    await signInWithSurfaces(page)

    await openTaskParts(task(page, 'Superficies'))
    await markPart(page, 'Superficies', 'Cocina').click()
    await expect(markPart(page, 'Superficies', 'Salón')).toBeFocused()
    await markPart(page, 'Superficies', 'Dormitorio').click()
    await expect(markPart(page, 'Superficies', 'Salón')).toBeFocused()
    await markPart(page, 'Superficies', 'Salón').click()

    await expect(task(page, 'Superficies')).toContainText(nextWeekend())
    await expect(page.getByRole('heading', { level: 3, name: 'Superficies' })).toBeFocused()
  })

  test('con una sola parte por hacer, basta su botón: no hay «Marcar todo como hecho»', async ({
    page,
  }) => {
    await signInWithSurfaces(page)
    await openTaskParts(task(page, 'Superficies'))
    await expect(markAll(page, 'Superficies')).toBeVisible()
    await markPart(page, 'Superficies', 'Cocina').click()
    await markPart(page, 'Superficies', 'Salón').click()

    await expect(task(page, 'Superficies')).toContainText('Llevas 75 %')
    await expect(markAll(page, 'Superficies')).toHaveCount(0)
    await expect(markPart(page, 'Superficies', 'Dormitorio')).toBeVisible()
  })

  test('en una tarea de cada N días, al marcar todas las partes vuelve a tocar N días después', async ({
    page,
  }) => {
    await signIn(page, uniqueEmail())
    await addTaskWithParts(page, 'Cocina a fondo', 'Cada N días desde la última vez')
    const kitchen = task(page, 'Cocina a fondo')

    await openTaskParts(task(page, 'Cocina a fondo'))
    await markPart(page, 'Cocina a fondo', 'Horno').click()
    await expect(kitchen).toContainText('Llevas 60 %')
    await expect(kitchen).toContainText('Toca hoy')
    await markPart(page, 'Cocina a fondo', 'Nevera').click()

    const next = dueOn(addDays(todayInMadrid(), 7))
    await expect(kitchen).toContainText(next)
    // Ya está hecha hoy: las partes de la vuelta siguiente no se marcan el mismo día.
    // (Sí sale «Cambiar fecha», de la US-41.)
    await expect(kitchen.getByRole('button', { name: /^Marcar/ })).toHaveCount(0)
    await page.reload()
    await expect(kitchen).toContainText(next)
  })

  test('una tarea puntual desaparece al marcar su última parte', async ({ page }) => {
    await signIn(page, uniqueEmail())
    await addTaskWithParts(page, 'Cocina a fondo', 'Puntual')

    await openTaskParts(task(page, 'Cocina a fondo'))
    await markPart(page, 'Cocina a fondo', 'Nevera').click()
    await expect(task(page, 'Cocina a fondo')).toContainText('Llevas 40 %')
    await page.reload()
    await expect(task(page, 'Cocina a fondo')).toContainText('Llevas 40 %')
    await openTaskParts(task(page, 'Cocina a fondo'))
    await markPart(page, 'Cocina a fondo', 'Horno').click()

    await expect(task(page, 'Cocina a fondo')).toHaveCount(0)
    await page.reload()
    await expect(task(page, 'Baño')).toBeVisible()
    await expect(task(page, 'Cocina a fondo')).toHaveCount(0)
  })

  test('antes de que empiece su vuelta, las partes se ven pero no se pueden marcar', async ({ page }) => {
    await signInWithSurfaces(page)
    await openTaskParts(task(page, 'Superficies'))
    await markAll(page, 'Superficies').click()

    // El finde siguiente aún no ha empezado.
    const surfaces = task(page, 'Superficies')
    await expect(surfaces).toContainText(nextWeekend())
    await expect(taskParts(surfaces)).toHaveCount(3)
    // (Sí sale «Mover a otro finde», de la US-42.)
    await expect(surfaces.getByRole('button', { name: /^(Marcar|Hecha)/ })).toHaveCount(0)
  })

  test('si falla el guardado, la app lo dice y la parte no se muestra como hecha', async ({ page }) => {
    await signInWithSurfaces(page)
    const surfaces = task(page, 'Superficies')

    // Sin conexión con Supabase al guardar.
    await page.route('**/rest/v1/task_part_completions*', (route) => route.abort('internetdisconnected'))
    await openTaskParts(task(page, 'Superficies'))
    await markPart(page, 'Superficies', 'Cocina').click()

    await expect(saveErrorNotice(page, 'Superficies · Cocina')).toContainText('No se ha podido guardar. Revisa la conexión e inténtalo de nuevo.')
    await saveErrorNotice(page, 'Superficies · Cocina').getByRole('button', { name: 'Cerrar' }).click()
    await expect(surfaces).toContainText('Llevas 0 %')
    await expect(doneMark(page, 'Superficies', 'Cocina')).toHaveCount(0)
    await expect(markPart(page, 'Superficies', 'Cocina')).toBeEnabled()

    await page.unroute('**/rest/v1/task_part_completions*')
    await page.reload()
    await expect(surfaces).toContainText('Llevas 0 %')
    await openTaskParts(task(page, 'Superficies'))
    await expect(markPart(page, 'Superficies', 'Cocina')).toBeVisible()
  })

  test('si Supabase da un error al marcarlo todo, la app lo dice y no se marca ninguna parte', async ({
    page,
  }) => {
    await signInWithSurfaces(page)
    const surfaces = task(page, 'Superficies')

    await page.route('**/rest/v1/task_part_completions*', (route) =>
      route.fulfill({
        status: 500,
        contentType: 'application/json',
        body: JSON.stringify({ code: 'XX000', message: 'Error interno', details: null, hint: null }),
      }),
    )
    await openTaskParts(task(page, 'Superficies'))
    await markAll(page, 'Superficies').click()

    await expect(saveErrorNotice(page, 'Superficies')).toContainText('No se ha podido guardar. Revisa la conexión e inténtalo de nuevo.')
    await saveErrorNotice(page, 'Superficies').getByRole('button', { name: 'Cerrar' }).click()
    await expect(surfaces).toContainText('Llevas 0 %')
    await expect(markAll(page, 'Superficies')).toBeEnabled()
  })

  // Dos dispositivos (aquí, dos pestañas) con la lista abierta.
  test('si la parte ya se había marcado en otro dispositivo, la app lo dice y la muestra al día', async ({
    page,
    context,
  }) => {
    await signInWithSurfaces(page)
    const other = await context.newPage()
    await other.goto('/')
    await openTaskParts(task(other, 'Superficies'))
    await expect(markPart(other, 'Superficies', 'Cocina')).toBeVisible()

    await openTaskParts(task(page, 'Superficies'))
    await markPart(page, 'Superficies', 'Cocina').click()
    await expect(task(page, 'Superficies')).toContainText('Llevas 50 %')

    await markPart(other, 'Superficies', 'Cocina').click()
    await expect(saveErrorNotice(other, 'Superficies · Cocina')).toContainText('Ya estaba marcada como hecha.')
    await saveErrorNotice(other, 'Superficies · Cocina').getByRole('button', { name: 'Cerrar' }).click()
    await expect(task(other, 'Superficies')).toContainText('Llevas 50 %')
    await expect(markPart(other, 'Superficies', 'Cocina')).toHaveCount(0)
  })

  // La vuelta la calcula el móvil con su reloj; el día lo pone la base de datos.
  test('si la fecha del dispositivo no es la de hoy, la app lo dice y no marca la parte', async ({ page }) => {
    const email = uniqueEmail()
    await page.clock.setFixedTime(new Date('2026-10-31T12:00:00+01:00')) // un sábado pasado
    await signIn(page, email)
    await setAllTasksCreatedOn(email, '2026-10-01')
    await page.reload()
    const surfaces = task(page, 'Superficies')
    await expect(surfaces).toContainText('Toca este finde')

    await openTaskParts(task(page, 'Superficies'))
    await markPart(page, 'Superficies', 'Cocina').click()

    await expect(saveErrorNotice(page, 'Superficies · Cocina')).toContainText('No se ha podido guardar: la fecha de este dispositivo no es la de hoy. Revisa la fecha y la hora.')
    await saveErrorNotice(page, 'Superficies · Cocina').getByRole('button', { name: 'Cerrar' }).click()
    await expect(surfaces).toContainText('Llevas 0 %')
  })

  // Regresión posible: la app lee solo las últimas partes hechas de cada tarea. Con muchas
  // de vueltas antiguas, las de la vuelta en curso tienen que seguir llegando.
  test('con muchas partes hechas en vueltas antiguas, las de esta vuelta se siguen viendo al volver a entrar', async ({
    page,
  }) => {
    const email = uniqueEmail()
    await signIn(page, email)
    await setAllTasksCreatedOn(email, addDays(todayInMadrid(), -120))
    // Once findes a medias: Cocina y Salón hechas, Dormitorio no (22 partes hechas).
    await addPastPartCompletions(email, 'Superficies', ['Cocina', 'Salón'], 11)
    await page.reload()
    const surfaces = task(page, 'Superficies')
    await expect(surfaces).toContainText('Llevas 0 %')

    await openTaskParts(task(page, 'Superficies'))
    await markPart(page, 'Superficies', 'Dormitorio').click()
    await expect(surfaces).toContainText('Llevas 25 %')
    await markPart(page, 'Superficies', 'Cocina').click()
    await expect(surfaces).toContainText('Llevas 75 %')

    await page.reload()
    await expect(surfaces).toContainText('Llevas 75 %')
    await openTaskParts(task(page, 'Superficies'))
    await expect(doneMark(page, 'Superficies', 'Cocina')).toBeVisible()
    await expect(doneMark(page, 'Superficies', 'Dormitorio')).toBeVisible()
    await expect(markPart(page, 'Superficies', 'Salón')).toBeEnabled()
  })

  test.describe('en inglés', () => {
    test.use({ locale: 'en-US' })

    test('las partes, el progreso y los botones salen en inglés', async ({ page }) => {
      const email = uniqueEmail()
      await signInInEnglish(page, email)
      await expect(page.getByRole('list', { name: 'Your tasks' })).toBeVisible()
      await setAllTasksCreatedOn(email, addDays(todayInMadrid(), -30))
      await page.reload()
      const surfaces = taskInEnglish(page, 'Surfaces')

      await expect(surfaces).toContainText('0 % done')
      await openTaskParts(surfaces)
      await surfaces.getByRole('button', { name: 'Mark Kitchen as done' }).click()

      await expect(surfaces).toContainText('50 % done')
      await expect(taskParts(surfaces)).toContainText(['Kitchen 50 %', 'Living room 25 %', 'Bedroom 25 %'])
      await expect(taskParts(surfaces).first().getByText(`Done on ${formatShortDate(todayInMadrid(), 'en')}`, { exact: true })).toBeVisible()
      await expect(surfaces.getByRole('button', { name: 'Undo Kitchen' })).toBeVisible()
      await expect(surfaces.getByRole('button', { name: 'Mark Living room as done' })).toBeVisible()
      await expect(surfaces.getByRole('button', { name: 'Mark all as done' })).toBeVisible()
    })
  })
})
