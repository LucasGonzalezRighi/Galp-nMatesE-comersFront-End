import { readdirSync, readFileSync, statSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

/** Carpeta de este test: los módulos de la escena. */
const SCENE_DIR = fileURLToPath(new URL('.', import.meta.url))

/** `public/` de la tienda. */
const PUBLIC_DIR = fileURLToPath(new URL('../../../../../public', import.meta.url))

/** Lo más que puede pesar una textura: se bajan todas juntas antes de que aparezca el mate. */
const MAX_TEXTURE_BYTES = 256 * 1024

/** Las direcciones `/hero/3d/...` que piden los módulos de la escena. */
const TEXTURE_URLS = [
  ...new Set(
    readdirSync(SCENE_DIR)
      .filter((file) => file.endsWith('.ts') && !file.endsWith('.test.ts'))
      .flatMap((file) =>
        [...readFileSync(`${SCENE_DIR}/${file}`, 'utf8').matchAll(/'(\/hero\/3d\/[^']+)'/g)].map(
          (match) => match[1] ?? '',
        ),
      ),
  ),
].sort()

describe('texturas del mate 3D', () => {
  it('la escena pide el interior curado, la yerba y el frente del paquete', () => {
    expect(TEXTURE_URLS).toEqual([
      '/hero/3d/mate-interior.webp',
      '/hero/3d/yerba-albedo.jpg',
      '/hero/3d/yerba-canarias-front.jpg',
    ])
  })

  it('cada textura existe en public/ y no pasa de 256 KB', () => {
    for (const url of TEXTURE_URLS) {
      const size = statSync(`${PUBLIC_DIR}${url}`).size

      expect(size, url).toBeGreaterThan(0)
      expect(size, url).toBeLessThanOrEqual(MAX_TEXTURE_BYTES)
    }
  })

  it('en public/hero/3d no queda ninguna textura que la escena no use', () => {
    const files = readdirSync(`${PUBLIC_DIR}/hero/3d`).map((file) => `/hero/3d/${file}`)

    expect(files.sort()).toEqual(TEXTURE_URLS)
  })
})
