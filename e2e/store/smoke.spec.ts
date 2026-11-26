import type { Page } from '@playwright/test'
import { gotoStore } from '../support/store'
import { expect, test } from '../support/test'

/** Las seis líneas de productos, como las muestra la página de inicio. */
const CATEGORY_NAMES = [
  'Imperiales',
  'Torpedos',
  'Camioneros',
  'Ranchero y Galleta',
  'Bombillones',
  'Yerbas',
]

test.describe('tienda: humo', () => {
  test('la página de inicio muestra el título y las seis líneas', async ({ page }) => {
    await gotoStore(page, '/')
    await expect(
      page.getByRole('heading', { level: 1, name: /Encontrá\s*tu mate\./ }),
    ).toBeVisible()
    const main = page.getByRole('main')
    for (const name of CATEGORY_NAMES) {
      await expect(main.getByRole('link', { name: new RegExp(name) }).first()).toBeAttached()
    }
  })

  test('el navegador lee el catálogo por /api/v1 al abrir el buscador', async ({ page }) => {
    await gotoStore(page, '/')
    const catalog = page.waitForResponse(
      (response) => response.url().includes('/api/v1/products') && response.status() === 200,
    )
    await page.getByRole('button', { name: 'Buscar', exact: true }).click()
    await catalog
    await expect(page.getByRole('searchbox', { name: 'Buscar' })).toBeVisible()
  })

  test('la página del kit muestra el descuento que viene de los ajustes', async ({ page }) => {
    await gotoStore(page, '/kit')
    await expect(page.getByText('el kit tiene −10% sobre el total')).toBeVisible()
  })

  test('GET /api/v1/categories responde 200 con seis líneas', async ({ request }) => {
    const response = await request.get('/api/v1/categories')
    expect(response.status()).toBe(200)
    const categories: unknown = await response.json()
    expect(categories).toHaveLength(CATEGORY_NAMES.length)
  })

  test('la respuesta de la página de inicio trae la cabecera de CSP', async ({ page }) => {
    const response = await page.goto('/')
    expect(response?.headers()['content-security-policy']).toContain("default-src 'self'")
  })
})

/** Las pantallas donde se ven fotos de productos: el inicio, la tienda y una ficha. */
const PHOTO_PATHS = ['/', '/tienda', '/producto/mate-imperial-premium']

/**
 * Baja la página de a una pantalla, así las fotos diferidas (`loading="lazy"`) se piden, hasta
 * llegar al final.
 */
async function scrollThrough(page: Page): Promise<void> {
  await expect
    .poll(
      async () =>
        page.evaluate(async () => {
          window.scrollBy({ top: Math.round(window.innerHeight * 0.8), behavior: 'instant' })
          await new Promise((resolve) => setTimeout(resolve, 150))
          return (
            document.documentElement.scrollHeight - window.innerHeight - Math.ceil(window.scrollY)
          )
        }),
      { timeout: 30_000, intervals: [0] },
    )
    .toBeLessThanOrEqual(1)
}

/** Las fotos que el navegador ya pidió y todavía no terminaron de llegar. */
async function pendingImages(page: Page): Promise<number> {
  return page.evaluate(
    () => [...document.images].filter((image) => image.currentSrc !== '' && !image.complete).length,
  )
}

/** Las fotos que terminaron de cargar sin imagen: rotas (`complete` y `naturalWidth` en 0). */
async function brokenImages(page: Page): Promise<string[]> {
  return page.evaluate(() =>
    [...document.images]
      .filter((image) => image.currentSrc !== '' && image.complete && image.naturalWidth === 0)
      .map((image) => `${image.alt || '(sin alt)'}: ${image.currentSrc}`),
  )
}

test.describe('tienda: humo de las fotos', () => {
  for (const path of PHOTO_PATHS) {
    test(`en ${path} ninguna foto responde con error ni queda rota`, async ({ page }) => {
      const failed: string[] = []
      page.on('response', (response) => {
        if (response.request().resourceType() === 'image' && response.status() >= 400) {
          failed.push(`${String(response.status())} ${response.url()}`)
        }
      })

      await gotoStore(page, path)
      await scrollThrough(page)
      await expect.poll(() => pendingImages(page), { timeout: 15_000 }).toBe(0)

      expect(failed, 'fotos que respondieron con error').toEqual([])
      expect(await brokenImages(page), 'fotos que cargaron sin imagen').toEqual([])
    })
  }
})
