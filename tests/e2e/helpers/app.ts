import { expect, type Locator, type Page } from '@playwright/test'
import { addDays, localDateIn } from '../../../src/domain/dates'
import { setAllTasksCreatedOn } from './database'
import { uniqueEmail, waitForSignInEmail, type SignInEmail } from './mailbox'

// Pasos comunes de las pruebas e2e. Necesitan Supabase en local: usan su buzón de pruebas.

/** Escribe el email en la pantalla de entrar y pide el código. */
export async function requestSignInEmail(page: Page, email: string) {
  await page.goto('/')
  await page.getByLabel('Correo electrónico').fill(email)
  await page.getByRole('button', { name: 'Continuar' }).click()
}

/**
 * Entra con el enlace del email y espera a «Qué toca».
 * Con `after`, espera a un email más nuevo que ese (para entrar por segunda vez).
 */
export async function signIn(page: Page, email: string, after?: SignInEmail): Promise<SignInEmail> {
  await requestSignInEmail(page, email)
  await expect(page.getByRole('heading', { name: 'Revisa tu correo' })).toBeVisible()
  const signInEmail = await waitForSignInEmail(email, { after })
  await page.goto(signInEmail.link)
  await expect(page.getByRole('button', { name: 'Qué toca' })).toBeVisible()
  return signInEmail
}

/** La tarjeta de una tarea de «Qué toca» (la lista «Tus tareas»), por su nombre. */
export function task(page: Page, name: string) {
  return page
    .getByRole('list', { name: 'Tus tareas' })
    .getByRole('listitem')
    .filter({ has: page.getByRole('heading', { level: 3, name, exact: true }) })
}

/** Las partes de la tarjeta de una tarea (US-39), en su orden. */
export function taskParts(card: Locator) {
  return card.getByRole('list', { name: /^(Partes|Parts)$/ }).getByRole('listitem')
}

/** Los nombres de las tareas de «Qué toca», en el orden en que salen. */
export function taskNames(page: Page) {
  return page
    .getByRole('list', { name: 'Tus tareas' })
    .getByRole('listitem')
    .getByRole('heading', { level: 3 })
}

/** El formulario «Nueva tarea» (US-33). */
export function newTaskForm(page: Page) {
  return page.getByRole('form', { name: 'Nueva tarea' })
}

/** Hoy en Madrid, con el reloj de verdad: el día que apunta la base de datos. */
export function todayInMadrid(): string {
  return localDateIn('Europe/Madrid', new Date())
}

export async function openSettings(page: Page) {
  const toggle = page.getByRole('button', { name: /^(Ajustes|Settings)$/ })
  // El selector de la pantalla de acceso no está dentro de Ajustes.
  const login = page.getByRole('heading', { name: /^(Te damos la bienvenida|Welcome)$/ })
  await expect(toggle.or(login)).toBeVisible()
  if (await toggle.isVisible() && (await toggle.getAttribute('aria-expanded')) === 'false') {
    await toggle.click()
  }
}

export function taskActions(card: Locator) {
  return card.getByRole('button', { name: /^(Acciones de |Actions for )/ })
}

export async function openTaskActions(card: Locator) {
  const toggle = taskActions(card)
  if ((await toggle.getAttribute('aria-expanded')) === 'false') await toggle.click()
}

/**
 * US-39 y US-61 · El botón de las partes de una tarjeta, que dice de qué tarea son y cuánto se
 * lleva («Partes de Superficies · 50 %»): para comprobar el %, `toHaveAccessibleName(/ · 50 %$/)`.
 */
export function partsToggle(card: Locator) {
  return card.getByRole('button', { name: /^(Partes de|Parts of) .+ · \d+ %$/ })
}

export async function openTaskParts(card: Locator) {
  const toggle = partsToggle(card)
  if ((await toggle.getAttribute('aria-expanded')) === 'false') await toggle.click()
}

/** Entra con el enlace del email, con la app en inglés (con el dispositivo en inglés, `locale`). */
export async function signInInEnglish(page: Page, email: string): Promise<SignInEmail> {
  await page.goto('/')
  await page.getByLabel('Email').fill(email)
  await page.getByRole('button', { name: 'Continue' }).click()
  await expect(page.getByRole('heading', { name: 'Check your email' })).toBeVisible()
  const signInEmail = await waitForSignInEmail(email)
  await page.goto(signInEmail.link)
  await expect(page.getByRole('button', { name: 'What’s due' })).toBeVisible()
  return signInEmail
}

/** La tarjeta de una tarea, con la app en inglés. */
export function taskInEnglish(page: Page, name: string) {
  return page
    .getByRole('list', { name: 'Your tasks' })
    .getByRole('listitem')
    .filter({ has: page.getByRole('heading', { level: 3, name, exact: true }) })
}

/** El botón de un idioma, en la pantalla de entrar o en Ajustes. */
export function languageButton(page: Page, name: 'Español' | 'English') {
  return page.getByRole('button', { name, exact: true })
}

/**
 * US-63 y US-73 · Deshace algo desde el histórico: pulsa el icono de la tarjeta de esa tarea,
 * «No la hice», «Reactivar» o, en una vuelta saltada (US-49), «No la salté» (en inglés, «Not
 * done», «Reactivate» o «Not skipped»), y, en «No la hice» y «No la salté», confirma con «Deshacer»
 * («Undo»).
 */
export async function undoFromHistory(
  page: Page,
  taskName: string,
  option: 'No la hice' | 'Reactivar' | 'No la salté' | 'Not done' | 'Reactivate' | 'Not skipped',
) {
  const history = page.getByRole('region', { name: /^(Histórico|History)$/ })
  await history.getByRole('button', { name: `${option}: ${taskName}`, exact: true }).click()
  if (option === 'Reactivar' || option === 'Reactivate') return
  // `has`, desde la página: dentro de la tarjeta no está la región del histórico.
  const button = page.getByRole('button', { name: `${option}: ${taskName}`, exact: true })
  const entry = history.getByRole('listitem').filter({ has: button })
  await entry
    .getByRole('form')
    .getByRole('button', { name: /^(Deshacer|Undo)$/ })
    .click()
}

/**
 * US-73 · El icono de esa tarea en el histórico, para deshacer («No la hice», «No la salté» o
 * «Reactivar»): solo lo tiene lo que se puede deshacer (US-63).
 */
export function historyAction(page: Page, taskName: string) {
  return page
    .getByRole('region', { name: /^(Histórico|History)$/ })
    .getByRole('button', {
      name: new RegExp(`^(No la hice|No la salté|Reactivar|Not done|Not skipped|Reactivate): ${taskName}$`),
    })
}

/**
 * US-47 · El aviso de un fallo al marcar una tarea o sus partes, por su título: el nombre de la
 * tarea y, si era solo una parte, el de la parte («Superficies · Cocina»).
 */
export function saveErrorNotice(page: Page, title: string) {
  return page.getByRole('dialog', { name: title, exact: true })
}

/**
 * Entra con un usuario nuevo y hace como si sus tareas por defecto se hubieran creado hace
 * `days` días (con 0, de hoy). Espera a que salga la lista, con `visible` en ella.
 */
export async function signInWithTasksFrom(page: Page, days: number, visible = 'Superficies') {
  const email = uniqueEmail()
  await signIn(page, email)
  if (days > 0) {
    await setAllTasksCreatedOn(email, addDays(todayInMadrid(), -days))
    await page.reload()
  }
  await expect(task(page, visible)).toBeVisible()
  return email
}

/** US-39 · Entra con tareas de hace 30 días y abre las partes de «Superficies». */
export async function signInWithSurfaces(page: Page) {
  const email = await signInWithTasksFrom(page, 30)
  await openTaskParts(task(page, 'Superficies'))
  await expect(markPart(page, 'Superficies', 'Cocina')).toBeVisible()
  return email
}

/** US-65 · El círculo que marca una parte de esa tarea como hecha. */
export function markPart(page: Page, taskName: string, part: string) {
  return task(page, taskName).getByRole('button', { name: `Marcar ${part} de ${taskName} como hecha`, exact: true })
}

/** US-44 y US-65 · El círculo verde que deshace una parte hecha de esa tarea. */
export function undoPart(page: Page, taskName: string, part: string) {
  return task(page, taskName).getByRole('button', { name: `Deshacer ${part} de ${taskName}`, exact: true })
}

/** US-55 · Como volver a la app (desde otra app o desde la pantalla de inicio). */
export function returnToApp(page: Page) {
  return page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
}
