import { expect, test, type Page } from '@playwright/test'
import { formatDayMonth } from '../../src/domain/dates'
import { nextWeekends } from '../../src/domain/new-task'
import { openTaskParts, newTaskForm, signIn, task, taskActions, taskNames, todayInMadrid, taskParts } from './helpers/app'
import { dueWeekend } from './helpers/due'
import { uniqueEmail } from './helpers/mailbox'

// US-33 · Añadir una tarea (#42)
//
// Necesitan Supabase en local (npx supabase start): usan su buzón de pruebas.
// Usan el reloj de verdad: el día en que se crea la tarea lo pone la base de datos.
// Lo que no se puede guardar se prueba también en tests/unit/domain/new-task.test.ts
// (el formulario) y tests/integration/create-task.test.ts (la base de datos).

async function openForm(page: Page) {
  await page.getByRole('button', { name: 'Añadir tarea' }).click()
  await expect(newTaskForm(page)).toBeVisible()
}

async function addParts(page: Page, names: string[]) {
  for (const [index, name] of names.entries()) {
    await newTaskForm(page).getByRole('button', { name: 'Añadir parte' }).click()
    await newTaskForm(page).getByLabel(`Parte ${index + 1}`, { exact: true }).fill(name)
  }
}

test.describe('US-33 · Añadir una tarea', () => {
  test('no se puede guardar una tarea sin nombre o sin frecuencia', async ({ page }) => {
    await signIn(page, uniqueEmail())
    await expect(taskNames(page)).toHaveCount(6)
    await openForm(page)

    await newTaskForm(page).getByRole('button', { name: 'Guardar tarea' }).click()

    await expect(newTaskForm(page)).toContainText('Escribe el nombre de la tarea.')
    await expect(newTaskForm(page)).toContainText('Elige cada cuánto toca.')

    // Con nombre pero sin frecuencia, tampoco.
    await newTaskForm(page).getByLabel('Nombre').fill('Regar las plantas')
    await newTaskForm(page).getByRole('button', { name: 'Guardar tarea' }).click()
    await expect(newTaskForm(page)).not.toContainText('Escribe el nombre de la tarea.')
    await expect(newTaskForm(page)).toContainText('Elige cada cuánto toca.')

    // No se ha guardado nada.
    await newTaskForm(page).getByRole('button', { name: 'Cancelar' }).click()
    await expect(taskNames(page)).toHaveCount(6)
    await page.reload()
    await expect(taskNames(page)).toHaveCount(6)
  })

  test('las partes son opcionales: añado una tarea sin partes y sale en la lista', async ({
    page,
  }) => {
    await signIn(page, uniqueEmail())
    await openForm(page)

    await newTaskForm(page).getByLabel('Nombre').fill('Regar las plantas')
    await newTaskForm(page).getByLabel('Cada N días desde la última vez').check()
    await newTaskForm(page).getByLabel('Cada cuántos días').fill('7')
    await newTaskForm(page).getByRole('button', { name: 'Guardar tarea' }).click()

    await expect(newTaskForm(page)).toHaveCount(0)
    const added = task(page, 'Regar las plantas')
    await expect(added).toContainText('Cada 7 días desde la última vez')
    await expect(added).toContainText('Toca hoy')
    await expect(added).not.toContainText('%')

    // Está guardada: sigue al volver a entrar.
    await page.reload()
    await expect(task(page, 'Regar las plantas')).toContainText('Cada 7 días desde la última vez')
  })

  test('si tiene partes, todas cuentan lo mismo', async ({ page }) => {
    await signIn(page, uniqueEmail())
    await openForm(page)

    await newTaskForm(page).getByLabel('Nombre').fill('Cocina a fondo')
    await newTaskForm(page).getByLabel('Puntual').check()
    await addParts(page, ['Horno', 'Nevera', 'Campana'])
    await expect(newTaskForm(page)).toContainText('Si no cambias los pesos, todas cuentan lo mismo.')
    await newTaskForm(page).getByRole('button', { name: 'Guardar tarea' }).click()

    await openTaskParts(task(page, 'Cocina a fondo'))
    await expect(taskParts(task(page, 'Cocina a fondo'))).toContainText(['Horno 34 %', 'Nevera 33 %', 'Campana 33 %'])
    await page.reload()
    await openTaskParts(task(page, 'Cocina a fondo'))
    await expect(taskParts(task(page, 'Cocina a fondo'))).toContainText(['Horno 34 %', 'Nevera 33 %', 'Campana 33 %'])
  })

  test('puedo quitar una parte antes de guardar, y una parte sin nombre no deja guardar', async ({
    page,
  }) => {
    await signIn(page, uniqueEmail())
    await openForm(page)
    await newTaskForm(page).getByLabel('Nombre').fill('Terraza')
    await newTaskForm(page).getByLabel('Semanal, en fin de semana').check()
    await addParts(page, ['Suelo', 'Macetas'])
    await newTaskForm(page).getByRole('button', { name: 'Añadir parte' }).click()

    await newTaskForm(page).getByRole('button', { name: 'Guardar tarea' }).click()
    await expect(newTaskForm(page)).toContainText('Escribe el nombre de la parte o quítala.')

    await newTaskForm(page).getByRole('button', { name: 'Quitar parte 3' }).click()
    await newTaskForm(page).getByRole('button', { name: 'Quitar parte 1' }).click()
    await newTaskForm(page).getByRole('button', { name: 'Guardar tarea' }).click()

    await expect(task(page, 'Terraza')).toContainText('Macetas 100 %')
    await expect(task(page, 'Terraza')).toContainText('Semanal, en fin de semana')
  })

  test('las de cada 15 días empiezan el fin de semana que elijo, de los dos próximos', async ({
    page,
  }) => {
    const [first, second] = nextWeekends(todayInMadrid())
    await signIn(page, uniqueEmail())
    await openForm(page)
    await newTaskForm(page).getByLabel('Nombre').fill('Limpiar el horno')
    await newTaskForm(page).getByLabel('Fin de semana cada 15 días').check()

    // Sale elegido el primero.
    await expect(newTaskForm(page).getByLabel(`Finde del ${formatDayMonth(first, 'es')}`)).toBeChecked()
    await newTaskForm(page).getByLabel(`Finde del ${formatDayMonth(second, 'es')}`).check()
    await newTaskForm(page).getByRole('button', { name: 'Guardar tarea' }).click()

    await expect(task(page, 'Limpiar el horno')).toContainText(dueWeekend(second))
  })

  test('«Cancelar» vuelve a la lista sin guardar nada', async ({ page }) => {
    await signIn(page, uniqueEmail())
    // Con la lista ya cargada: si no, se cerraría el formulario mientras aún se carga.
    await expect(taskNames(page)).toHaveCount(6)
    await openForm(page)
    await newTaskForm(page).getByLabel('Nombre').fill('No la quiero')
    await newTaskForm(page).getByLabel('Puntual').check()

    await newTaskForm(page).getByRole('button', { name: 'Cancelar' }).click()

    await expect(newTaskForm(page)).toHaveCount(0)
    await expect(task(page, 'No la quiero')).toHaveCount(0)
    await expect(taskNames(page)).toHaveCount(6)
    // Y no se ha guardado: tampoco sale al volver a cargar la app.
    await page.reload()
    await expect(taskNames(page)).toHaveCount(6)
    await expect(task(page, 'No la quiero')).toHaveCount(0)
  })

  // Para usarlo con el teclado o con un lector de pantalla (VoiceOver).
  test('el foco va al nombre al abrir, vuelve a «Añadir tarea» al cerrar, y al guardar lo anuncia', async ({
    page,
  }) => {
    await signIn(page, uniqueEmail())
    await openForm(page)
    await expect(newTaskForm(page).getByLabel('Nombre')).toBeFocused()

    await newTaskForm(page).getByRole('button', { name: 'Cancelar' }).click()
    await expect(page.getByRole('button', { name: 'Añadir tarea' })).toBeFocused()

    await openForm(page)
    await newTaskForm(page).getByLabel('Nombre').fill('Regar las plantas')
    await newTaskForm(page).getByLabel('Puntual').check()
    await newTaskForm(page).getByRole('button', { name: 'Guardar tarea' }).click()

    await expect(page.getByRole('status').filter({ hasText: 'Tarea añadida' })).toHaveText(
      'Tarea añadida: Regar las plantas.',
    )
    await expect(page.getByRole('button', { name: 'Añadir tarea' })).toBeFocused()
  })

  test('si no se puede guardar, lo dice y no se pierde lo escrito', async ({ page }) => {
    await signIn(page, uniqueEmail())
    await page.route('**/rest/v1/rpc/create_task', (route) =>
      route.fulfill({ status: 500, contentType: 'application/json', body: '{"message":"Error"}' }),
    )
    await openForm(page)
    await newTaskForm(page).getByLabel('Nombre').fill('Regar las plantas')
    await newTaskForm(page).getByLabel('Puntual').check()

    await newTaskForm(page).getByRole('button', { name: 'Guardar tarea' }).click()

    await expect(newTaskForm(page).getByRole('alert')).toHaveText(
      'No se ha podido guardar la tarea. Revisa la conexión e inténtalo de nuevo.',
    )
    await expect(newTaskForm(page).getByLabel('Nombre')).toHaveValue('Regar las plantas')
    await expect(newTaskForm(page).getByLabel('Puntual')).toBeChecked()
    // #148 · El foco no se pierde: vuelve al botón pulsado, para reintentarlo.
    await expect(newTaskForm(page).getByRole('button', { name: 'Guardar tarea' })).toBeFocused()
  })

  // #148 · Mientras se guarda, el resto de la página sigue activo: si llevo el foco a otro
  // sitio, el fallo no me lo quita.
  test('si muevo el foco a otra tarea mientras se guarda, el fallo no me lo quita', async ({ page }) => {
    await signIn(page, uniqueEmail())
    let failSave: () => void = () => {}
    const saveFailed = new Promise<void>((resolve) => (failSave = resolve))
    await page.route('**/rest/v1/rpc/create_task', async (route) => {
      await saveFailed
      await route.fulfill({ status: 500, contentType: 'application/json', body: '{"message":"Error"}' })
    })
    await openForm(page)
    await newTaskForm(page).getByLabel('Nombre').fill('Regar las plantas')
    await newTaskForm(page).getByLabel('Puntual').check()
    await newTaskForm(page).getByRole('button', { name: 'Guardar tarea' }).click()
    await expect(newTaskForm(page).getByLabel('Nombre')).toBeDisabled()

    const otherTask = taskActions(task(page, 'Cristales y espejos'))
    await otherTask.focus()
    failSave()

    await expect(newTaskForm(page).getByRole('alert')).toBeVisible()
    await expect(otherTask).toBeFocused()
  })

  // Para no añadirla dos veces: si se guarda pero la lista no se puede poner al día
  // (por ejemplo, se corta la conexión justo después), lo dice.
  test('si se guarda pero no se puede poner al día la lista, lo dice', async ({ page }) => {
    await signIn(page, uniqueEmail())
    // La lista ya ha cargado: lo que falla es solo ponerla al día después de guardar.
    await expect(task(page, 'Baño')).toBeVisible()
    await openForm(page)
    await newTaskForm(page).getByLabel('Nombre').fill('Regar las plantas')
    await newTaskForm(page).getByLabel('Puntual').check()
    await page.route('**/rest/v1/tasks?*', (route) =>
      route.fulfill({ status: 500, contentType: 'application/json', body: '{"message":"Error"}' }),
    )

    await newTaskForm(page).getByRole('button', { name: 'Guardar tarea' }).click()

    await expect(newTaskForm(page)).toHaveCount(0)
    await expect(page.getByRole('alert')).toHaveText(
      'La tarea se ha guardado, pero no se ha podido poner al día la lista. Vuelve a cargar la página para verla.',
    )
    await page.unroute('**/rest/v1/tasks?*')
    await page.reload()
    await expect(task(page, 'Regar las plantas')).toBeVisible()
  })

  // Criterio añadido con la US-54: no puede haber dos tareas con el mismo nombre.
  test('no puede llamarse como otra de mis tareas, aunque cambien las mayúsculas o los espacios', async ({
    page,
  }) => {
    await signIn(page, uniqueEmail())
    // La app comprueba el nombre con las tareas de la lista: se espera a que haya cargado.
    // Si no, lo rechaza la base de datos al guardar (la prueba siguiente).
    await expect(task(page, 'Cristales y espejos')).toBeVisible()
    await openForm(page)
    const form = newTaskForm(page)
    await form.getByLabel('Nombre').fill(' cristales Y espejos')
    await form.getByLabel('Puntual').check()
    await form.getByRole('button', { name: 'Guardar tarea' }).click()

    await expect(form).toContainText('Ya tienes una tarea con ese nombre.')
    await expect(form.getByLabel('Nombre')).toBeFocused()

    await form.getByLabel('Nombre').fill('Cristales del salón')
    await form.getByRole('button', { name: 'Guardar tarea' }).click()
    await expect(task(page, 'Cristales del salón')).toBeVisible()
  })

  test('si ya hay una tarea con ese nombre (añadida en otro dispositivo), la app lo dice al guardar', async ({
    page,
  }) => {
    await signIn(page, uniqueEmail())
    await page.route('**/rest/v1/rpc/create_task*', (route) =>
      route.fulfill({
        status: 409,
        contentType: 'application/json',
        body: JSON.stringify({ code: '23505', message: 'Ya tienes una tarea con ese nombre.' }),
      }),
    )
    await openForm(page)
    const form = newTaskForm(page)
    await form.getByLabel('Nombre').fill('Regar las plantas')
    await form.getByLabel('Puntual').check()
    await form.getByRole('button', { name: 'Guardar tarea' }).click()

    await expect(form.getByRole('alert')).toHaveText('Ya tienes una tarea con ese nombre.')
    await expect(form.getByRole('button', { name: 'Guardar tarea' })).toBeEnabled()
    // #148 · El foco vuelve a «Nombre», como cuando lo detecta la app, para corregirlo.
    await expect(form.getByLabel('Nombre')).toBeFocused()
  })
})
