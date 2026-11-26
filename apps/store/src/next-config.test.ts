import { PHASE_PRODUCTION_BUILD, PHASE_PRODUCTION_SERVER } from 'next/constants'
import { getPathMatch } from 'next/dist/shared/lib/router/utils/path-match'
import { readdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it, vi } from 'vitest'
import nextConfig from '../next.config'
import { EnvError } from './lib/env'
import { STORE_IMAGES } from './lib/images'

/** Lo que tiene que decir `Cache-Control` en un archivo de `public/`: una semana, y un mes de gracia. */
const PUBLIC_CACHE_CONTROL = 'public, max-age=604800, stale-while-revalidate=2592000'

/** Las carpetas de `public/` de la tienda (hoy `brand`, `cursors`, `hero` y `mock-images`). */
const PUBLIC_FOLDERS = readdirSync(fileURLToPath(new URL('../public', import.meta.url)), {
  withFileTypes: true,
})
  .filter((entry) => entry.isDirectory())
  .map((entry) => entry.name)

/**
 * Las cabeceras que `headers()` le pone a una ruta con la tienda en producción y en modo mock.
 * Las reglas se comparan como lo hace Next (`getPathMatch` con `strict`, igual que
 * `next/dist/server/lib/router-utils/filesystem.js`) y se aplican en orden: ante la misma
 * cabecera gana la última.
 */
async function headersFor(pathname: string): Promise<Record<string, string>> {
  vi.stubEnv('NODE_ENV', 'production')
  vi.stubEnv('API_MODE', 'mock')
  vi.stubEnv('MOCK_ALLOWED_IN_PRODUCTION', 'true')
  const rules = (await nextConfig(PHASE_PRODUCTION_SERVER).headers?.()) ?? []
  const result: Record<string, string> = {}
  for (const rule of rules) {
    const matches = getPathMatch(rule.source, { strict: true, removeUnnamedParams: true })
    if (matches(pathname) === false) continue
    for (const header of rule.headers) result[header.key.toLowerCase()] = header.value
  }
  return result
}

afterEach(() => {
  vi.unstubAllEnvs()
})

describe('next.config', () => {
  it('el optimizador de imágenes usa STORE_IMAGES (patrones sin búsqueda, anchos, calidad y tope del caché)', () => {
    vi.stubEnv('NODE_ENV', 'production')
    vi.stubEnv('API_MODE', 'mock')
    vi.stubEnv('MOCK_ALLOWED_IN_PRODUCTION', 'true')

    expect(nextConfig(PHASE_PRODUCTION_SERVER).images).toBe(STORE_IMAGES)
  })

  it('en producción sin API_MODE no carga para servir (next start); sí para compilar (next build y next typegen)', () => {
    vi.stubEnv('NODE_ENV', 'production')
    vi.stubEnv('API_MODE', '')

    expect(() => nextConfig(PHASE_PRODUCTION_SERVER)).toThrow(EnvError)
    expect(() => nextConfig(PHASE_PRODUCTION_BUILD)).not.toThrow()
  })
})

describe('next.config: caché de los archivos de public/', () => {
  it.each([
    '/hero/world/pieces.jpg',
    '/hero/3d/yerba-albedo.jpg',
    '/brand/galpon-wordmark.png',
    '/brand/galpon-mark.svg',
    '/mock-images/mate-imperial-premium.jpg',
    '/cursors/mate.png',
  ])('%s se guarda una semana en el navegador y se renueva de fondo hasta un mes', async (path) => {
    const headers = await headersFor(path)

    expect(headers['cache-control']).toBe(PUBLIC_CACHE_CONTROL)
  })

  it('no dice "immutable": los nombres de public/ no llevan hash', async () => {
    const headers = await headersFor('/hero/world/pieces.jpg')

    expect(headers['cache-control'] ?? '').not.toBe('')
    expect(headers['cache-control']).not.toContain('immutable')
  })

  it('cada carpeta de public/ tiene su regla (una carpeta nueva no queda con max-age=0 sin que nadie lo note)', async () => {
    expect(PUBLIC_FOLDERS.length).toBeGreaterThan(0)
    for (const folder of PUBLIC_FOLDERS) {
      const headers = await headersFor(`/${folder}/archivo.png`)

      expect(headers['cache-control'], folder).toBe(PUBLIC_CACHE_CONTROL)
    }
  })

  it('los archivos de public/ conservan las cabeceras de seguridad de la regla general', async () => {
    const headers = await headersFor('/brand/galpon-mark.svg')

    expect(headers['x-content-type-options']).toBe('nosniff')
    expect(headers['content-security-policy']).toContain("default-src 'self'")
  })

  it.each([
    '/',
    '/tienda',
    '/producto/mate-imperial-premium',
    '/cuenta/ingresar',
    '/checkout/pago-simulado',
    '/api/v1/products',
    '/_next/image',
    '/_next/static/chunks/app.js',
    '/heroes',
    '/brandy/foto.png',
  ])('%s no recibe Cache-Control de la configuración: lo decide Next', async (path) => {
    const headers = await headersFor(path)

    expect(headers).not.toHaveProperty('cache-control')
    expect(headers['x-content-type-options']).toBe('nosniff')
  })
})
