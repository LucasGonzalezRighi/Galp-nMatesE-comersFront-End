// @ts-check
/**
 * Humo de la tienda publicada: comprueba que las fotos se ven. Solo hace pedidos GET.
 *
 * Baja `/`, `/tienda` y las fichas de los productos con foto de Cloudinary (hasta 5, de la API
 * pública de la tienda). Falla si alguna página no responde 200, si el HTML todavía pasa fotos
 * externas por el optimizador de Next (`/_next/image?url=https…`, que responde 400 con las de
 * Cloudinary) o si alguna foto no responde 200 con `content-type: image/*` (de cada `<img>` pide el
 * primer candidato del `srcset`, o el `src` si no tiene). Avisa, sin fallar, si falta la cabecera
 * `Link` con el preconnect a Cloudinary o si la segunda visita a una ficha no sale de la caché
 * (`x-nextjs-cache: HIT`) o tarda más de 1 s.
 *
 * Uso: `npm run smoke:produccion` (contra https://galponmates.com.ar) o
 * `npm run smoke:produccion -- http://localhost:4460`. Sale con 1 si encontró algún problema.
 *
 * @module
 */
import { existsSync, realpathSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

/** Tienda que se revisa si no se pasa otra por argumento. */
export const DEFAULT_BASE_URL = 'https://galponmates.com.ar'

/** Origen de las fotos que sube el cliente desde el dashboard. */
export const CLOUDINARY_ORIGIN = 'https://res.cloudinary.com'

/** Cuántas fichas con foto de Cloudinary se revisan como mucho. */
export const MAX_PRODUCTS = 5

/** Más que esto en la segunda visita a una ficha es un aviso: tendría que salir de la caché. */
export const SLOW_CACHED_MS = 1000

/** Lo que tarda como mucho cada pedido antes de darlo por perdido. */
const TIMEOUT_MS = 60_000

/** Cuántas fotos se piden a la vez. */
const PARALLEL_IMAGES = 4

/** Marca de una foto externa pasada por el optimizador de Next. */
const OPTIMIZER_MARK = '_next/image?url=https'

/** Las entidades que React escribe en los atributos del HTML. */
const ENTITIES = /** @type {Record<string, string>} */ ({
  amp: '&',
  quot: '"',
  apos: "'",
  lt: '<',
  gt: '>',
})

/**
 * Traduce las entidades de HTML de un atributo (`&amp;`, `&quot;`, `&#x27;`, `&#39;`…).
 *
 * @param {string} text - El valor tal como viene en el HTML.
 * @returns {string} El texto con las entidades traducidas.
 */
export function decodeEntities(text) {
  return text.replace(/&(#x[0-9a-f]+|#[0-9]+|[a-z]+);/gi, (whole, /** @type {string} */ name) => {
    if (name.startsWith('#x') || name.startsWith('#X')) {
      return String.fromCodePoint(Number.parseInt(name.slice(2), 16))
    }
    if (name.startsWith('#')) return String.fromCodePoint(Number.parseInt(name.slice(1), 10))
    return ENTITIES[name.toLowerCase()] ?? whole
  })
}

/**
 * Las fotos (`<img>`) de una página, con su `src` y su `srcset` ya sin entidades.
 *
 * @param {string} html - El HTML de la página.
 * @returns {{ alt: string, src: string | null, srcset: string | null }[]} Una por etiqueta, en orden.
 */
export function extractImages(html) {
  const images = []
  for (const [tag] of html.matchAll(/<img\b[^>]*>/gi)) {
    /** @type {Record<string, string>} */
    const attributes = {}
    for (const match of tag.matchAll(/([a-zA-Z:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) {
      const [, name = '', double, single] = match
      attributes[name.toLowerCase()] = decodeEntities(double ?? single ?? '')
    }
    images.push({
      alt: attributes.alt ?? '',
      src: attributes.src ?? null,
      srcset: attributes.srcset ?? null,
    })
  }
  return images
}

/**
 * La dirección del primer candidato de un `srcset` (`"a.webp 384w, b.webp 640w"` → `"a.webp"`).
 *
 * @param {string} srcset - El valor del atributo, sin entidades.
 * @returns {string | null} La dirección, o `null` si el `srcset` está vacío.
 */
export function firstSrcsetCandidate(srcset) {
  const first = srcset.trim().split(/,\s+/)[0]?.trim() ?? ''
  const url = first.split(/\s+/)[0] ?? ''
  return url === '' ? null : url
}

/**
 * La dirección que se pide para comprobar una foto: el primer candidato del `srcset` o, si no
 * tiene, el `src`. Las `data:` no se piden.
 *
 * @param {{ src: string | null, srcset: string | null }} image - Una foto de {@link extractImages}.
 * @param {string} pageUrl - La página donde está, para resolver las direcciones relativas.
 * @returns {string | null} La dirección absoluta, o `null` si no hay nada que pedir.
 */
export function imageUrlToCheck(image, pageUrl) {
  const candidate =
    (image.srcset === null ? null : firstSrcsetCandidate(image.srcset)) ?? image.src ?? null
  if (candidate === null || candidate === '' || candidate.startsWith('data:')) return null
  return new URL(candidate, pageUrl).href
}

/**
 * Cuántas veces el HTML pasa una foto externa por el optimizador de Next.
 *
 * @param {string} html - El HTML de la página.
 * @returns {number} Las apariciones de `_next/image?url=https` (0 es lo esperado).
 */
export function countOptimizerLeaks(html) {
  return html.split(OPTIMIZER_MARK).length - 1
}

/**
 * Los productos de una página de la API cuya foto principal es de Cloudinary.
 *
 * @param {{ items?: { slug?: unknown, mainImage?: { url?: unknown } | null }[] }} page - La
 *   respuesta de `GET /api/v1/products`.
 * @param {number} [max] - Cuántos devolver como mucho; por omisión {@link MAX_PRODUCTS}.
 * @returns {string[]} Sus `slug`, en el orden de la API.
 */
export function cloudinaryProductSlugs(page, max = MAX_PRODUCTS) {
  const slugs = []
  for (const item of page.items ?? []) {
    const url = item.mainImage?.url
    if (typeof item.slug === 'string' && typeof url === 'string' && isCloudinaryUrl(url)) {
      slugs.push(item.slug)
    }
  }
  return slugs.slice(0, max)
}

/**
 * Indica si una dirección es de una foto de Cloudinary.
 *
 * @param {string} url - La dirección.
 * @returns {boolean} `true` si empieza con `https://res.cloudinary.com/`.
 */
function isCloudinaryUrl(url) {
  return url.startsWith(`${CLOUDINARY_ORIGIN}/`)
}

/**
 * Indica si la cabecera `Link` le pide al navegador abrir la conexión con un origen
 * (`<https://res.cloudinary.com>; rel=preconnect`). Next la manda como cabecera, no como etiqueta
 * en el HTML.
 *
 * @param {string | null} header - El valor de la cabecera `Link`, o `null` si no vino.
 * @param {string} origin - El origen buscado.
 * @returns {boolean} `true` si hay un preconnect a ese origen.
 */
export function hasPreconnect(header, origin) {
  if (header === null) return false
  return header.split(/,(?=\s*<)/).some((part) => {
    const target = /<([^>]*)>/.exec(part)?.[1]
    const rel = /;\s*rel="?([^";]*)"?/i.exec(part)?.[1] ?? ''
    return target === origin && rel.toLowerCase().split(/\s+/).includes('preconnect')
  })
}

/**
 * El aviso de la segunda visita a una ficha, si no salió de la caché o tardó demasiado.
 *
 * @param {{ cache: string | null, ms: number }} visit - La cabecera `x-nextjs-cache` y lo que tardó.
 * @returns {string | null} El aviso, o `null` si salió de la caché a tiempo.
 */
export function cacheWarning({ cache, ms }) {
  const problems = []
  if (cache !== 'HIT') {
    problems.push(`no salió de la caché (x-nextjs-cache: ${cache ?? 'sin cabecera'})`)
  }
  if (ms > SLOW_CACHED_MS) problems.push(`tardó ${String(Math.round(ms))} ms`)
  return problems.length === 0 ? null : `la segunda visita ${problems.join(' y ')}`
}

/**
 * Pide una dirección con GET y un tiempo máximo.
 *
 * @param {string} url - La dirección.
 * @returns {Promise<{ response: Response, body: string, ms: number }>} La respuesta, el cuerpo y
 *   lo que tardó en llegar entero.
 */
async function get(url) {
  const start = performance.now()
  const response = await fetch(url, {
    method: 'GET',
    redirect: 'follow',
    signal: AbortSignal.timeout(TIMEOUT_MS),
    headers: { 'user-agent': 'galpon-smoke/1.0' },
  })
  const body = await response.text()
  return { response, body, ms: performance.now() - start }
}

/**
 * Pide una foto y dice si llegó bien.
 *
 * @param {string} url - La dirección de la foto.
 * @returns {Promise<string | null>} El problema, o `null` si respondió 200 con `image/*`.
 */
async function checkImage(url) {
  try {
    const response = await fetch(url, { method: 'GET', signal: AbortSignal.timeout(TIMEOUT_MS) })
    await response.arrayBuffer()
    const type = response.headers.get('content-type') ?? 'sin content-type'
    if (response.status !== 200) return `respondió ${String(response.status)} (${type})`
    if (!type.startsWith('image/')) return `respondió 200 pero con ${type}`
    return null
  } catch (error) {
    return `no respondió (${error instanceof Error ? error.message : String(error)})`
  }
}

/**
 * Lee todas las páginas del catálogo público.
 *
 * @param {string} baseUrl - La tienda.
 * @returns {Promise<{ items: { slug?: unknown, mainImage?: { url?: unknown } | null }[] }>} Todos
 *   los productos juntos.
 */
async function readCatalog(baseUrl) {
  const items = []
  for (let page = 1; page <= 20; page += 1) {
    const { response, body } = await get(
      `${baseUrl}/api/v1/products?pageSize=100&page=${String(page)}`,
    )
    if (response.status !== 200) {
      throw new Error(`el catálogo respondió ${String(response.status)}`)
    }
    const json = /** @type {{ items: never[], total: number }} */ (JSON.parse(body))
    items.push(...json.items)
    if (json.items.length === 0 || items.length >= json.total) break
  }
  return { items }
}

/**
 * Corre el humo contra una tienda y lo cuenta en la salida.
 *
 * @param {string} baseUrl - La tienda, sin la barra final.
 * @param {(line: string) => void} log - Dónde escribir cada línea.
 * @returns {Promise<{ failures: number, warnings: number }>} Cuántos problemas y avisos hubo.
 */
export async function runSmoke(baseUrl, log) {
  let failures = 0
  let warnings = 0
  /** @param {string} line */
  const fail = (line) => {
    failures += 1
    log(`  FALLA  ${line}`)
  }
  /** @param {string} line */
  const warn = (line) => {
    warnings += 1
    log(`  AVISO  ${line}`)
  }

  log(`Humo de ${baseUrl} (solo pedidos GET)`)
  /** @type {string[]} */
  let slugs = []
  try {
    slugs = cloudinaryProductSlugs(await readCatalog(baseUrl))
    log(
      slugs.length === 0
        ? 'Ningún producto tiene foto de Cloudinary: se revisan solo el inicio y la tienda.'
        : `Fichas con foto de Cloudinary: ${slugs.join(', ')}`,
    )
  } catch (error) {
    fail(`no se pudo leer el catálogo: ${error instanceof Error ? error.message : String(error)}`)
  }

  const paths = ['/', '/tienda', ...slugs.map((slug) => `/producto/${slug}`)]
  /** @type {Set<string>} */
  const checked = new Set()
  for (const path of paths) {
    const url = `${baseUrl}${path}`
    log(`\n${path}`)
    let page
    try {
      page = await get(url)
    } catch (error) {
      fail(`la página no respondió (${error instanceof Error ? error.message : String(error)})`)
      continue
    }
    if (page.response.status !== 200) {
      fail(`la página respondió ${String(page.response.status)}`)
      continue
    }
    log(`  ok     la página respondió 200 en ${String(Math.round(page.ms))} ms`)
    if (path === '/' && !hasPreconnect(page.response.headers.get('link'), CLOUDINARY_ORIGIN)) {
      warn(`la cabecera Link no trae el preconnect a ${CLOUDINARY_ORIGIN}`)
    }
    const leaks = countOptimizerLeaks(page.body)
    if (leaks > 0) {
      fail(
        `el HTML pasa ${String(leaks)} direcciones de fotos externas por /_next/image (el optimizador responde 400: la foto no se ve)`,
      )
    }
    const urls = extractImages(page.body)
      .map((image) => imageUrlToCheck(image, url))
      .filter((item) => item !== null && !checked.has(item))
    const unique = [...new Set(/** @type {string[]} */ (urls))]
    let broken = 0
    for (let index = 0; index < unique.length; index += PARALLEL_IMAGES) {
      const batch = unique.slice(index, index + PARALLEL_IMAGES)
      const results = await Promise.all(batch.map((item) => checkImage(item)))
      results.forEach((problem, position) => {
        const item = batch[position] ?? ''
        checked.add(item)
        if (problem !== null) {
          broken += 1
          fail(`foto rota: ${item} ${problem}`)
        }
      })
    }
    log(
      `  ok     ${String(unique.length - broken)} de ${String(unique.length)} fotos nuevas llegaron bien`,
    )
  }

  const [firstSlug] = slugs
  if (firstSlug !== undefined) {
    const path = `/producto/${firstSlug}`
    log(`\nCaché de ${path} (dos visitas seguidas)`)
    try {
      await get(`${baseUrl}${path}`)
      const second = await get(`${baseUrl}${path}`)
      const visit = { cache: second.response.headers.get('x-nextjs-cache'), ms: second.ms }
      const warning = cacheWarning(visit)
      if (warning === null)
        log(`  ok     la segunda visita salió de la caché en ${String(Math.round(visit.ms))} ms`)
      else warn(warning)
    } catch (error) {
      warn(`no se pudo medir la caché (${error instanceof Error ? error.message : String(error)})`)
    }
  }

  log(
    failures === 0
      ? `\nTodo bien: las fotos se ven${warnings > 0 ? `, con ${String(warnings)} aviso(s)` : ''}.`
      : `\nHay ${String(failures)} problema(s)${warnings > 0 ? ` y ${String(warnings)} aviso(s)` : ''}: revisá las líneas con FALLA.`,
  )
  return { failures, warnings }
}

/**
 * Indica si este archivo es el punto de entrada de `node` (y no un import, como en los tests).
 *
 * @returns {boolean} `true` si se ejecutó con `node scripts/smoke-produccion.mjs`.
 */
function isEntryPoint() {
  const entry = process.argv[1]
  if (entry === undefined || !existsSync(entry)) return false
  return realpathSync(entry) === realpathSync(fileURLToPath(import.meta.url))
}

if (isEntryPoint()) {
  const baseUrl = (process.argv[2] ?? DEFAULT_BASE_URL).replace(/\/+$/, '')
  const { failures } = await runSmoke(baseUrl, (line) => {
    process.stdout.write(`${line}\n`)
  })
  process.exitCode = failures > 0 ? 1 : 0
}
