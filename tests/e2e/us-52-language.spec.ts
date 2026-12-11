import { expect, test, type Page } from '@playwright/test'
import { addDays, dayOfWeek, daysBetween } from '../../src/domain/dates'
import { languageButton, openSettings, openTaskParts, signIn, signInInEnglish, task, taskParts, todayInMadrid } from './helpers/app'
import {
  accountLanguage,
  removeAccountLanguage,
  setAllTasksCreatedOn,
  setTaskCreatedOn,
} from './helpers/database'
import { uniqueEmail, waitBeforeNextEmail, waitForSignInEmail } from './helpers/mailbox'

// US-52 · La app en inglés y en castellano (#85)
//
// Necesitan Supabase en local (npx supabase start): usan su buzón de pruebas.
// El resto de pruebas e2e usan el navegador en castellano (playwright.config.ts); aquí se
// cambia el idioma del navegador con test.use({ locale }).
// Los textos de las fechas y de cada tarea se prueban también en
// tests/unit/domain/language.test.ts.

/**
 * El orden de las tareas por defecto de un hogar nuevo en «What’s due», según el día. La de cada
 * 15 días empieza el sábado 5 de diciembre de 2026 (migración …_default_task_keys.sql), así que
 * toca en los findes pares desde entonces.
 */
function expectedEnglishOrder(today: string): string[] {
  const weekday = dayOfWeek(today)
  if (![0, 6].includes(weekday)) {
    return ['Bathroom', 'Windows and mirrors', 'Scrub the floor', 'Clean the grout', 'Surfaces', 'Vacuum Cati’s things']
  }
  const saturday = addDays(today, weekday === 0 ? -1 : 0)
  const vacuumToday = daysBetween('2026-12-05', saturday) % 14 === 0
  return vacuumToday
    ? ['Surfaces', 'Bathroom', 'Vacuum Cati’s things', 'Windows and mirrors', 'Scrub the floor', 'Clean the grout']
    : ['Surfaces', 'Bathroom', 'Windows and mirrors', 'Scrub the floor', 'Clean the grout', 'Vacuum Cati’s things']
}

test.describe('US-52 · La primera vez, la app sale en el idioma del dispositivo', () => {
  test.describe('con el dispositivo en castellano', () => {
    test.use({ locale: 'es-AR' })

    test('sale en castellano', async ({ page }) => {
      await page.goto('/')
      await expect(page.getByRole('heading', { level: 1, name: 'My House Cleaning' })).toBeVisible()
      await expect(page.getByRole('heading', { name: 'Te damos la bienvenida' })).toBeVisible()
      await expect(page).toHaveTitle('My House Cleaning')
      await expect(page.locator('html')).toHaveAttribute('lang', 'es')
    })
  })

  test.describe('con el dispositivo en inglés', () => {
    test.use({ locale: 'en-GB' })

    test('sale en inglés', async ({ page }) => {
      await page.goto('/')
      await expect(page.getByRole('heading', { level: 1, name: 'My House Cleaning' })).toBeVisible()
      await expect(page.getByRole('heading', { name: 'Welcome' })).toBeVisible()
      await expect(page).toHaveTitle('My House Cleaning')
      await expect(page.locator('html')).toHaveAttribute('lang', 'en')
    })
  })

  test.describe('con el dispositivo en otro idioma', () => {
    test.use({ locale: 'fr-FR' })

    test('sale en inglés', async ({ page }) => {
      await page.goto('/')
      await expect(page.getByRole('heading', { name: 'Welcome' })).toBeVisible()
    })
  })
})

test.describe('US-52 · Puedo cambiar el idioma, y se mantiene', () => {
  test('en la pantalla de entrar, y sigue al volver a abrir la app', async ({ page }) => {
    await page.goto('/')
    await expect(page.getByRole('heading', { name: 'Te damos la bienvenida' })).toBeVisible()
    await expect(languageButton(page, 'Español')).toHaveAttribute('aria-pressed', 'true')

    await openSettings(page)
    await languageButton(page, 'English').click()

    await expect(page.getByRole('heading', { name: 'Welcome' })).toBeVisible()
    await expect(languageButton(page, 'English')).toHaveAttribute('aria-pressed', 'true')
    await expect(page.getByRole('group', { name: 'Language' })).toBeVisible()

    await page.reload()
    await expect(page.getByRole('heading', { name: 'Welcome' })).toBeVisible()
    await expect(page).toHaveTitle('My House Cleaning')
  })

  test('dentro de la app, junto a «Cerrar sesión», y vuelta al castellano', async ({ page }) => {
    await signIn(page, uniqueEmail())
    await expect(task(page, 'Superficies')).toBeVisible()

    await openSettings(page)
    await languageButton(page, 'English').click()

    await openSettings(page)
    await expect(page.getByRole('button', { name: 'Sign out' })).toBeVisible()
    await expect(page.getByRole('list', { name: 'Your tasks' })).toBeVisible()
    await page.reload()
    await openSettings(page)
    await expect(page.getByRole('button', { name: 'Sign out' })).toBeVisible()

    await openSettings(page)
    await languageButton(page, 'Español').click()
    await openSettings(page)
    await expect(page.getByRole('button', { name: 'Cerrar sesión' })).toBeVisible()
    await expect(task(page, 'Superficies')).toBeVisible()
  })
})

// Regresión: con dos pestañas en idiomas distintos, cada una guardaba su idioma en la
// cuenta al ver el de la otra, sin parar.
test.describe('US-52 · Con la app abierta en dos pestañas', () => {
  test('al cambiar el idioma en una, la otra cambia también, y el idioma se guarda una sola vez', async ({
    page,
    context,
  }) => {
    const email = uniqueEmail()
    await signIn(page, email)
    const other = await context.newPage()
    await other.goto('/')
    await openSettings(other)
    await expect(other.getByRole('button', { name: 'Cerrar sesión' })).toBeVisible()
    await expect.poll(() => accountLanguage(email)).toBe('es')

    let saves = 0
    await context.route('**/auth/v1/user', async (route) => {
      if (route.request().method() === 'PUT') saves++
      await route.continue()
    })

    await openSettings(page)
    await languageButton(page, 'English').click()

    await openSettings(other)
    await expect(other.getByRole('button', { name: 'Sign out' })).toBeVisible()
    await expect.poll(() => accountLanguage(email)).toBe('en')
    // Se da tiempo a que, si hubiera un bucle, se note.
    await page.waitForTimeout(1_500)
    expect(saves).toBeLessThanOrEqual(2)
    expect(await accountLanguage(email)).toBe('en')
  })
})

test.describe('US-52 · En inglés, todos los textos salen en inglés', () => {
  test.use({ locale: 'en-US' })

  function englishTask(page: Page, name: string) {
    return page
      .getByRole('list', { name: 'Your tasks' })
      .getByRole('listitem')
      .filter({ has: page.getByRole('heading', { level: 3, name, exact: true }) })
  }

  test('entrar: las pantallas, el email y los errores', async ({ page }) => {
    const email = uniqueEmail()
    await page.goto('/')
    await expect(
      page.getByText('Enter your email to access your home.'),
    ).toBeVisible()
    await page.getByLabel('Email').fill(email)
    await page.getByRole('button', { name: 'Continue' }).click()

    await expect(page.getByRole('heading', { name: 'Check your email' })).toBeVisible()
    await expect(page.getByText('with a code. Enter it here to sign in.')).toBeVisible()
    await expect(page.getByText('You can also tap the link in the email.')).toBeVisible()

    // El email de una cuenta nueva sale en el idioma de la app.
    const signInEmail = await waitForSignInEmail(email)
    expect(signInEmail.subject).toBe(`My House Cleaning code: ${signInEmail.code}`)

    const wrongCode = signInEmail.code === '000000' ? '111111' : '000000'
    await page.getByLabel('Code from the email').fill(wrongCode)
    await page.getByRole('button', { name: 'Sign in' }).click()
    await expect(page.getByRole('alert')).toHaveText(
      'The code is not correct or has expired. Check it or ask for another email.',
    )

    await page.getByLabel('Code from the email').fill(signInEmail.code)
    await page.getByRole('button', { name: 'Sign in' }).click()
    await expect(page.getByRole('button', { name: 'What’s due' })).toBeVisible()
  })

  test('la lista: el hogar, las tareas por defecto y sus partes, y marcar una', async ({ page }) => {
    await signInInEnglish(page, uniqueEmail())

    await expect(page.getByRole('list', { name: 'Your tasks' })).toBeVisible()
    await expect(
      page
        .getByRole('list', { name: 'Your tasks' })
        .getByRole('listitem')
        .getByRole('heading', { level: 3 }),
    ).toHaveText(
      // Con el reloj de verdad (US-29): de lunes a viernes, las de fin de semana tocan el finde
      // siguiente y van detrás de las puntuales. El sábado y el domingo, «Surfaces» toca hoy y va
      // la primera, y «Vacuum Cati’s things», cada 15 días, también toca hoy si es su finde.
      expectedEnglishOrder(todayInMadrid()),
      { ignoreCase: false, useInnerText: true },
    )
    await expect(englishTask(page, 'Surfaces')).toContainText('Weekly, at the weekend')
    await openTaskParts(englishTask(page, 'Surfaces'))
    await expect(taskParts(englishTask(page, 'Surfaces'))).toContainText(['Kitchen 50 %', 'Living room 25 %', 'Bedroom 25 %'])
    await expect(englishTask(page, 'Bathroom')).toContainText('Every 3 days since the last time')
    await expect(englishTask(page, 'Bathroom')).toContainText('Due today')
    await expect(englishTask(page, 'Scrub the floor')).toContainText('One-off')
    await expect(englishTask(page, 'Scrub the floor')).toContainText('No date')
    await expect(englishTask(page, 'Vacuum Cati’s things')).toContainText('Every other weekend')

    await englishTask(page, 'Scrub the floor').getByRole('button', { name: 'Mark Scrub the floor as done' }).click()
    await expect(englishTask(page, 'Scrub the floor')).toHaveCount(0)
    await openSettings(page)
    await expect(page.getByRole('button', { name: 'Sign out' })).toBeVisible()
  })

  test('añadir una tarea: el formulario, sus avisos y la tarea, que se ve como la escribo', async ({
    page,
  }) => {
    await signInInEnglish(page, uniqueEmail())
    await page.getByRole('button', { name: 'Add task' }).click()
    const form = page.getByRole('form', { name: 'New task' })

    await form.getByRole('button', { name: 'Save task' }).click()
    await expect(form).toContainText('Enter the name of the task.')
    await expect(form).toContainText('Choose how often it is due.')

    await form.getByLabel('Name').fill('Deep-clean the kitchen')
    await form.getByLabel('Every N days since the last time').check()
    await form.getByLabel('Every how many days').fill('7')
    await form.getByRole('button', { name: 'Add part' }).click()
    await form.getByLabel('Part 1', { exact: true }).fill('Oven')
    await form.getByRole('button', { name: 'Add part' }).click()
    await form.getByLabel('Part 2', { exact: true }).fill('Fridge')
    await expect(form).toContainText('If you don’t change the weights, all parts count the same.')
    await form.getByLabel('Weight of part 1', { exact: true }).fill('60')
    // Los avisos ya se ven (se ha intentado guardar): el de la suma sale al momento.
    await expect(form).toContainText('The weights must add up to 100 % (now they add up to 110 %).')
    await form.getByLabel('Weight of part 2', { exact: true }).fill('40')
    await expect(form).toContainText('Total: 100 %')
    await form.getByRole('button', { name: 'Save task' }).click()

    await expect(page.getByRole('status').filter({ hasText: 'Task added' })).toHaveText('Task added: Deep-clean the kitchen.')
    const added = englishTask(page, 'Deep-clean the kitchen')
    await expect(added).toContainText('Every 7 days since the last time')
    await openTaskParts(added)
    await expect(taskParts(added)).toContainText(['Oven 60 %', 'Fridge 40 %'])

    // En castellano, la tarea que he escrito yo sigue igual; las de por defecto cambian.
    await openSettings(page)
    await languageButton(page, 'Español').click()
    await openTaskParts(task(page, 'Deep-clean the kitchen'))
    await expect(taskParts(task(page, 'Deep-clean the kitchen'))).toContainText(['Oven 60 %', 'Fridge 40 %'])
    await expect(task(page, 'Baño')).toBeVisible()
  })

  test('las fechas también salen en inglés', async ({ page }) => {
    const email = uniqueEmail()
    await page.clock.setFixedTime(new Date('2026-10-28T12:00:00+01:00')) // un miércoles
    await signInInEnglish(page, email)
    await setAllTasksCreatedOn(email, '2026-10-01')
    await setTaskCreatedOn(email, 'Baño', '2026-10-26')
    await setTaskCreatedOn(email, 'Cristales y espejos', '2026-10-30')
    await page.reload()

    await expect(englishTask(page, 'Surfaces')).toContainText(
      '3 days overdue Was due the weekend of 24 Oct',
    )
    await expect(englishTask(page, 'Bathroom')).toContainText('2 days overdue Was due Mon 26 Oct')
    await expect(englishTask(page, 'Windows and mirrors')).toContainText('Fri 30 Oct · In 2 days')
    await expect(englishTask(page, 'Vacuum Cati’s things')).toContainText('Weekend of 5 Dec · In 38 days')

    await page.getByRole('button', { name: 'Add task' }).click()
    const form = page.getByRole('form', { name: 'New task' })
    await form.getByLabel('Every other weekend').check()
    await expect(form.getByLabel('Weekend of 31 Oct')).toBeChecked()
    await expect(form.getByLabel('Weekend of 7 Nov')).toBeVisible()
  })
})

test.describe('US-52 · El email para entrar, en el idioma de la cuenta', () => {
  test('una cuenta en castellano que pasa la app a inglés recibe el siguiente email en inglés', async ({
    page,
  }) => {
    const email = uniqueEmail()
    const first = await signIn(page, email)
    expect(first.subject).toBe(`Tu acceso a My House Cleaning: ${first.code}`)
    expect(await accountLanguage(email)).toBe('es')

    await openSettings(page)
    await languageButton(page, 'English').click()
    // La app guarda el idioma en la cuenta.
    await expect.poll(() => accountLanguage(email)).toBe('en')

    await openSettings(page)
    await page.getByRole('button', { name: 'Sign out' }).click()
    await waitBeforeNextEmail(page)
    await page.getByLabel('Email').fill(email)
    await page.getByRole('button', { name: 'Continue' }).click()
    const second = await waitForSignInEmail(email, { after: first })

    expect(second.subject).toBe(`My House Cleaning code: ${second.code}`)
  })

  // Las cuentas creadas antes de esta historia (como la de Sol) no tienen idioma guardado.
  test('una cuenta sin idioma guardado recibe el email en castellano, y la app lo guarda al entrar', async ({
    page,
  }) => {
    const email = uniqueEmail()
    const first = await signIn(page, email)
    await openSettings(page)
    await page.getByRole('button', { name: 'Cerrar sesión' }).click()
    await expect(page.getByRole('heading', { name: 'Te damos la bienvenida' })).toBeVisible()
    await removeAccountLanguage(email)
    expect(await accountLanguage(email)).toBeNull()

    await waitBeforeNextEmail(page)
    const second = await signIn(page, email, first)

    expect(second.subject).toBe(`Tu acceso a My House Cleaning: ${second.code}`)
    await expect.poll(() => accountLanguage(email)).toBe('es')
  })
})
