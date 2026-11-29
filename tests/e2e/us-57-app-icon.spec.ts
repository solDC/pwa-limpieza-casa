import { expect, test } from '@playwright/test'
import { requestSignInEmail } from './helpers/app'
import { uniqueEmail, waitForSignInEmail } from './helpers/mailbox'

// US-57 · Icono de la app con la casa del logo (#111)
//
// Que las imágenes son la casa no se puede comprobar con una prueba: se comprueba que la app
// enlaza las del logo (el favicon es el mismo SVG que el logo de la pantalla de entrar) y que
// cada una tiene el tamaño que pide cada sistema. Cómo se ven, a mano.

/** El ancho y el alto de un PNG, de su cabecera. */
function pngSize(png: Buffer): { width: number; height: number } {
  return { width: png.readUInt32BE(16), height: png.readUInt32BE(20) }
}

// El corazón de dentro de la casa, que solo tiene el logo (el icono de antes era un check).
const HEART = 'M32 44C27 40 23 37 25 33C27 29 31 30 32 33C34 30 38 29 40 33C42 37 37 41 32 44Z'

test.describe('US-57 · Icono de la app con la casa del logo', () => {
  test('el icono de la pestaña del navegador es la casa del logo', async ({ page, request }) => {
    await page.goto('/')
    const href = await page.locator('link[rel="icon"]').getAttribute('href')
    const favicon = await (await request.get(href!)).text()
    expect(favicon).toContain(HEART)
  })

  test('los iconos de la app instalada (iPhone y Android) tienen el tamaño que pide cada sistema', async ({
    page,
    request,
  }) => {
    await page.goto('/')
    const apple = await page.locator('link[rel="apple-touch-icon"]').getAttribute('href')
    expect(pngSize(await (await request.get(apple!)).body())).toEqual({ width: 180, height: 180 })

    const manifest = await (await request.get((await page.locator('link[rel="manifest"]').getAttribute('href'))!)).json()
    for (const icon of manifest.icons as { src: string; sizes: string }[]) {
      const [width, height] = icon.sizes.split('x').map(Number)
      expect(pngSize(await (await request.get(`/${icon.src}`)).body())).toEqual({ width, height })
    }
  })

  test('el email para entrar lleva el logo arriba', async ({ page }) => {
    const email = uniqueEmail()
    await requestSignInEmail(page, email)
    const signInEmail = await waitForSignInEmail(email)
    expect(signInEmail.html).toContain('/icons/logo-email.png')
    // Y la imagen existe en la app publicada.
    const logo = await page.request.get('/icons/logo-email.png')
    expect(pngSize(await logo.body())).toEqual({ width: 152, height: 152 })
  })
})
