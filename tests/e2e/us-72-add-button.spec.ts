import { expect, test, type Page } from '@playwright/test'
import { newTaskForm, signIn, signInInEnglish } from './helpers/app'
import { cancelTask } from './helpers/database'
import { uniqueEmail } from './helpers/mailbox'

// US-72 · «Añadir tarea» como botón redondo con «+» (#157)
//
// Necesitan Supabase en local (npx supabase start): usan su buzón de pruebas.

// El verde suave de la app (src/styles.css, --color-accent-soft) y el verde del «+».
const SOFT_GREEN = 'rgb(229, 234, 223)'
const GREEN = 'rgb(73, 104, 79)'

const DEFAULT_TASKS = ['Superficies', 'Baño', 'Aspirar cosas de Cati', 'Cristales y espejos', 'Cepillar suelo', 'Limpiar juntas']

const addButton = (page: Page) => page.getByRole('button', { name: 'Añadir tarea', exact: true })

test.describe('US-72 · «Añadir tarea» como botón redondo con «+»', () => {
  test('en «Qué toca», debajo de las pestañas y a la derecha, es un botón redondo y verde con «+», sin texto, de al menos 44 × 44', async ({
    page,
  }) => {
    await signIn(page, uniqueEmail())
    const button = addButton(page)
    await expect(button).toBeVisible()

    // Sin texto visible: solo el «+».
    await expect(button).toHaveText('')
    await expect(button.locator('svg')).toBeVisible()
    await expect(button).toHaveCSS('color', GREEN)

    // Lo que se ve es un círculo verde suave más pequeño que el área que se pulsa.
    await expect(page.getByRole('list', { name: 'Tus tareas' })).toBeVisible()
    const box = (await button.boundingBox())!
    expect(box.width).toBeGreaterThanOrEqual(44)
    expect(box.height).toBeGreaterThanOrEqual(44)
    const circle = await button.evaluate((element) => {
      const style = getComputedStyle(element, '::before')
      return { background: style.backgroundColor, width: style.width, height: style.height, radius: style.borderRadius }
    })
    expect(circle.background).toBe(SOFT_GREEN)
    expect(circle.width).toBe('36px')
    expect(circle.height).toBe('36px')
    expect(parseFloat(circle.width)).toBeLessThan(box.width)
    expect(circle.radius).toBe('50%')

    // Debajo de las pestañas y a la derecha: con tareas en la lista, justo antes del «−» de la
    // US-71, que va al borde.
    const tabs = (await page.locator('.home-tabs').boundingBox())!
    const minus = (await page.getByRole('button', { name: 'Cancelar varias tareas', exact: true }).boundingBox())!
    expect(box.y).toBeGreaterThanOrEqual(tabs.y + tabs.height)
    expect(minus.x - (box.x + box.width)).toBeLessThan(8)
    expect(Math.abs(minus.x + minus.width - (tabs.x + tabs.width))).toBeLessThan(2)
  })

  test('para el lector de pantalla se sigue llamando «Añadir tarea», y al pasar el ratón lo dice', async ({ page }) => {
    await signIn(page, uniqueEmail())
    await expect(addButton(page)).toHaveAccessibleName('Añadir tarea')
    await expect(addButton(page)).toHaveAttribute('title', 'Añadir tarea')
  })

  test('al pulsarlo se abre «Nueva tarea», y al cerrarlo el foco vuelve al botón', async ({ page }) => {
    await signIn(page, uniqueEmail())
    await addButton(page).click()
    const form = newTaskForm(page)
    await expect(form).toBeVisible()
    await expect(form.getByLabel('Nombre', { exact: true })).toBeFocused()

    await form.getByRole('button', { name: 'Cancelar' }).click()
    await expect(form).toHaveCount(0)
    await expect(addButton(page)).toBeFocused()
  })

  test('con la lista vacía, el aviso sigue invitando a añadir una tarea, con este botón', async ({ page }) => {
    const email = uniqueEmail()
    await signIn(page, email)
    for (const name of DEFAULT_TASKS) await cancelTask(email, name)
    await page.reload()

    await expect(page.getByText('No tienes tareas en «Qué toca». Añade una para empezar.')).toBeVisible()
    await expect(addButton(page)).toHaveText('')
    await addButton(page).click()
    await expect(newTaskForm(page)).toBeVisible()
  })

  test.describe('en inglés', () => {
    test.use({ locale: 'en-US' })

    test('se llama «Add task»', async ({ page }) => {
      await signInInEnglish(page, uniqueEmail())
      const button = page.getByRole('button', { name: 'Add task', exact: true })
      await expect(button).toHaveAccessibleName('Add task')
      await expect(button).toHaveAttribute('title', 'Add task')
      await expect(button).toHaveText('')
    })
  })
})
