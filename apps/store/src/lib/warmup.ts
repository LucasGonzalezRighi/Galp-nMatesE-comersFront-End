import { isSlugShaped } from './slug'

/**
 * Calentamiento de las páginas después de un aviso del backend.
 *
 * Las etiquetas de precios, stock, líneas y ajustes vencen al instante (`{ expire: 0 }`, ver
 * `revalidationProfileFor`), así que el próximo pedido a cada página espera el render completo.
 * Para que ese pedido no sea el de un visitante, la ruta `/api/revalidate` le pide al propio
 * servidor, después de responder, las páginas que más se visitan: el render lo paga ese pedido
 * interno y el visitante recibe la página ya guardada, con el dato nuevo.
 *
 * Las direcciones salen solo de {@link warmupPathsFor}: nunca de la URL ni de las cabeceras del
 * aviso.
 */

/**
 * Máximo de páginas que calienta un aviso: el inicio, la tienda y hasta diez fichas. Se piden de a
 * una, así que un aviso con muchas fichas no deja al servidor generando páginas durante minutos.
 */
export const MAX_WARMUP_PATHS = 12

/**
 * Cuánto se espera, después del aviso, antes de pedir la primera página.
 *
 * Next decide si una etiqueta ya venció comparando la hora del vencimiento (`Date.now()`) con otro
 * reloj del proceso (`performance.timeOrigin + performance.now()`, en `areTagsExpired` de
 * `next/dist/server/lib/incremental-cache/tags-manifest.external.js`). Si el segundo viene
 * atrasado unos milisegundos, durante ese rato la página no figura vencida sino "para regenerar de
 * fondo": quien la pide recibe la anterior, y la siguen recibiendo los visitantes hasta que
 * termina de generarse la nueva. Un pedido pegado al aviso cae justo ahí. Con esta espera, que es
 * mucho más larga que cualquier desfase normal, el calentamiento encuentra la página ya vencida.
 */
export const WARMUP_DELAY_MS = 1_000

/**
 * Cuánto sigue contando como "en vuelo" una página después de que terminó de llegar: Next termina
 * de guardarla (en memoria y en disco) un instante después de responderla. Un aviso que llega
 * mientras tanto vuelve a vencer sus etiquetas cuando pasa este rato, igual que si hubiera llegado
 * con la página a medio generar.
 */
export const WARMUP_SETTLE_MS = 1_000

/**
 * Tiempo máximo de cada página. Es largo a propósito: si se corta antes de que Next termine de
 * generarla, el calentamiento deja de saber que hay un render en vuelo (ver {@link createWarmup}).
 */
export const WARMUP_TIMEOUT_MS = 60_000

/** Un puerto TCP escrito en decimal. */
const PORT_PATTERN = /^\d{1,5}$/

/** El inicio y la tienda, en el orden en que se calientan. */
const ENTRY_PATHS = ['/', '/tienda'] as const

/**
 * Páginas de entrada que muestran lo que cambia con cada etiqueta general. Las líneas y los
 * ajustes están en el pie de todas las páginas; los combos y las opiniones destacadas, solo en el
 * inicio.
 */
const ENTRY_PATHS_BY_TAG: ReadonlyMap<string, readonly string[]> = new Map<
  string,
  readonly string[]
>([
  ['products', ENTRY_PATHS],
  ['categories', ENTRY_PATHS],
  ['settings', ENTRY_PATHS],
  ['combos', ['/']],
  ['reviews:featured', ['/']],
])

/** Etiquetas de una ficha: `product:{slug}` y `reviews:{slug}`. */
const PRODUCT_TAG = /^(?:product|reviews):(.+)$/

/**
 * Páginas que conviene calentar después de regenerar las etiquetas: el inicio y la tienda (con
 * `products`, `categories` o `settings`; con `combos` y `reviews:featured`, solo el inicio) y la
 * ficha de cada `product:{slug}` o `reviews:{slug}`. Las `content:*` no calientan nada: se
 * regeneran con `'max'`, que sirve lo anterior mientras tanto, así que nadie espera.
 *
 * Quedan afuera las líneas (`/tienda/{linea}`) y las fichas que el aviso no nombra, aunque también
 * hayan vencido: esas las sigue generando el primero que las visita.
 *
 * @param tags - Las etiquetas del aviso. Las que no son de la tienda, o traen un slug sin la forma
 *   de uno del contrato, se ignoran sin tirar.
 * @returns Rutas internas sin repetir, a lo sumo {@link MAX_WARMUP_PATHS}: primero el inicio y la
 *   tienda, después las fichas en el orden del aviso.
 * @example
 * warmupPathsFor(['products', 'product:mate-imperial'])
 * // ['/', '/tienda', '/producto/mate-imperial']
 */
export function warmupPathsFor(tags: readonly string[]): string[] {
  const entries = new Set<string>()
  const products = new Set<string>()
  for (const tag of tags) {
    const entryPaths = ENTRY_PATHS_BY_TAG.get(tag)
    if (entryPaths !== undefined) {
      for (const path of entryPaths) entries.add(path)
      continue
    }
    const slug = PRODUCT_TAG.exec(tag)?.[1]
    if (slug !== undefined && isSlugShaped(slug)) products.add(`/producto/${slug}`)
  }
  return [...ENTRY_PATHS.filter((path) => entries.has(path)), ...products].slice(
    0,
    MAX_WARMUP_PATHS,
  )
}

/**
 * Pide una página al propio servidor por la interfaz local (`http://127.0.0.1:{puerto}`) y espera
 * a que llegue entera: recién ahí Next terminó de generarla. El destino es siempre este servidor:
 * no se siguen redirecciones y la dirección no sale de nada que mande quien avisa.
 *
 * @param path - Ruta interna de {@link warmupPathsFor}.
 * @param port - Puerto en el que escucha la tienda (`PORT`, que `next start` deja definido).
 * @returns Lo que la tienda respondió en `x-nextjs-cache` (`MISS` si la generó para este pedido,
 *   `HIT` si ya estaba, `STALE` si entregó la anterior), o `null` si no vino.
 * @throws {Error} En español: si `port` no es un puerto, si `path` no es una ruta interna, si la
 *   conexión falla o pasa {@link WARMUP_TIMEOUT_MS}, o si la página responde un 5xx.
 */
export async function requestOwnPage(
  path: string,
  port: string | undefined,
): Promise<string | null> {
  if (port === undefined || !PORT_PATTERN.test(port)) {
    throw new Error('no se sabe en qué puerto escucha la tienda (PORT)')
  }
  if (!path.startsWith('/') || path.startsWith('//')) {
    throw new Error(`${JSON.stringify(path)} no es una ruta interna de la tienda`)
  }
  const response = await fetch(`http://127.0.0.1:${port}${path}`, {
    cache: 'no-store',
    redirect: 'manual',
    signal: AbortSignal.timeout(WARMUP_TIMEOUT_MS),
  })
  await response.arrayBuffer()
  if (response.status >= 500) throw new Error(`respondió ${String(response.status)}`)
  return response.headers.get('x-nextjs-cache')
}

/** Lo que el calentamiento le pide al servidor: la ruta le pasa lo real y las pruebas, dobles. */
export interface WarmupDeps {
  /**
   * Pide una página de la propia tienda y resuelve cuando terminó de llegar.
   *
   * @param path - Una ruta de {@link warmupPathsFor}.
   * @returns El `x-nextjs-cache` de la respuesta, o `null` si no vino.
   */
  requestPage: (path: string) => Promise<string | null>
  /**
   * Vuelve a vencer una etiqueta con su perfil (`revalidateTag`).
   *
   * @param tag - Una etiqueta del aviso.
   */
  expireTag: (tag: string) => void
  /**
   * Espera antes de seguir.
   *
   * @param ms - Milisegundos.
   */
  wait: (ms: number) => Promise<void>
  /**
   * Deja un aviso en el log del servidor.
   *
   * @param message - El aviso, en español.
   */
  log: (message: string) => void
}

/** El calentamiento de un servidor. Lo arma {@link createWarmup}. */
export interface Warmup {
  /**
   * Anota que llegó un aviso. Se llama antes de `revalidateTag`, en el mismo turno, para saber si
   * había una página en vuelo en ese momento.
   *
   * @param tags - Las etiquetas del aviso, ya validadas.
   * @returns La tarea para correr después de responder (`after`). Nunca rechaza.
   */
  begin: (tags: readonly string[]) => () => Promise<void>
}

/** El texto de un error, o el valor tal cual si lo que se tiró no es un `Error`. */
function reasonOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/**
 * Junta las páginas que quedaron anotadas de avisos anteriores con las de un aviso nuevo: sin
 * repetir, el inicio y la tienda primero y después las fichas en el orden en que llegaron, a lo
 * sumo {@link MAX_WARMUP_PATHS}.
 */
function mergePaths(pending: readonly string[], incoming: readonly string[]): string[] {
  const all = new Set([...pending, ...incoming])
  const entries = ENTRY_PATHS.filter((path) => all.has(path))
  for (const path of entries) all.delete(path)
  return [...entries, ...all].slice(0, MAX_WARMUP_PATHS)
}

/**
 * Arma el calentamiento de un servidor: hay que crear uno solo por proceso, porque recuerda la
 * página que está en vuelo.
 *
 * Cada aviso espera {@link WARMUP_DELAY_MS} y después pide sus páginas de a una. Si una sale
 * `STALE` (Next entregó la anterior en vez de generarla: el desfase de relojes que la espera busca
 * esquivar es más grande que la espera), se corta y queda en el log: seguir pidiendo solo le
 * estiraría a los visitantes el rato con la página anterior.
 *
 * Si llega otro aviso mientras tanto:
 *
 * - **antes de que el anterior pida su primera página** (dos guardados seguidos, o varios eventos
 *   del backend, que manda un aviso por cada uno): no hay ningún render en vuelo, así que no se
 *   pierde nada. El aviso nuevo se lleva las páginas del anterior junto con las suyas (sin repetir,
 *   con el mismo tope) y las pide después de su propia espera: ninguna página se pide a menos de
 *   {@link WARMUP_DELAY_MS} del último aviso. Vale también si el aviso nuevo no calienta nada
 *   (`content:*`);
 * - **con una página en vuelo** (o que terminó hace menos de {@link WARMUP_SETTLE_MS}, porque Next
 *   todavía la puede estar guardando): el calentamiento anterior se corta al terminar esa página
 *   (las que le faltaban quedan en el log) y el aviso nuevo espera a que termine, y
 *   {@link WARMUP_SETTLE_MS} más, y **vuelve a vencer sus etiquetas** en vez de calentar. Next fecha cada página guardada cuando termina de generarla,
 *   no cuando leyó los datos: la que estaba en vuelo pudo leer lo anterior al aviso y quedar
 *   guardada después, como si fuera nueva. Volver a vencer la descarta. Next aplica ese
 *   vencimiento cuando termina el `after`, así que este aviso no calienta: sus páginas las genera
 *   la próxima visita.
 *
 * @param deps - Ver {@link WarmupDeps}.
 * @returns Ver {@link Warmup}.
 */
export function createWarmup(deps: WarmupDeps): Warmup {
  /** Número del último aviso: un calentamiento sigue solo mientras sea el suyo. */
  let latest = 0
  /**
   * El pedido en vuelo, que termina {@link WARMUP_SETTLE_MS} después de que llegó la página (cuando
   * Next ya la guardó); nunca rechaza.
   */
  let inFlight: Promise<unknown> | null = null
  /**
   * Páginas de los avisos cuya tarea ya arrancó y todavía no pidieron ninguna: se las lleva el
   * último aviso cuando termina su espera.
   */
  let pending: readonly string[] = []

  /**
   * Pide una página y la deja anotada como en vuelo hasta {@link WARMUP_SETTLE_MS} después de que
   * termina, bien o mal. Devuelve apenas llega la página: la siguiente no espera ese rato.
   *
   * @returns `false` si la tienda entregó la página anterior (`STALE`): no hay que seguir.
   */
  async function warm(path: string): Promise<boolean> {
    const request = (async (): Promise<boolean> => {
      try {
        if ((await deps.requestPage(path)) !== 'STALE') return true
        deps.log(
          `El calentamiento recibió la página ${path} vencida (x-nextjs-cache: STALE) en vez de recién generada y se corta: revisá el reloj del servidor.`,
        )
        return false
      } catch (error) {
        deps.log(
          `No se pudo calentar la página ${path} después de regenerar la caché: ${reasonOf(error)}`,
        )
        return true
      }
    })()
    const settled = request.then(() => deps.wait(WARMUP_SETTLE_MS)).catch(() => undefined)
    inFlight = settled
    void settled.then(() => {
      if (inFlight === settled) inFlight = null
    })
    return request
  }

  return {
    begin(tags) {
      latest += 1
      const turn = latest
      const overlapped = inFlight
      return async () => {
        try {
          if (overlapped !== null) {
            await overlapped
            for (const tag of tags) deps.expireTag(tag)
            deps.log(
              'Llegó un aviso mientras se calentaba una página: se volvieron a vencer sus etiquetas y no se calienta nada más hasta el próximo aviso.',
            )
            return
          }
          pending = mergePaths(pending, warmupPathsFor(tags))
          // Si ya llegó otro aviso, las páginas quedan anotadas: las pide él después de su espera.
          if (turn !== latest || pending.length === 0) return
          await deps.wait(WARMUP_DELAY_MS)
          if (turn !== latest) return
          const paths = pending
          pending = []
          for (const [index, path] of paths.entries()) {
            if (turn !== latest) {
              deps.log(
                `El calentamiento se cortó porque llegó otro aviso: quedaron sin calentar ${paths.slice(index).join(', ')} (las genera la próxima visita).`,
              )
              return
            }
            if (!(await warm(path))) return
          }
        } catch (error) {
          deps.log(
            `No se pudo completar el calentamiento después de regenerar la caché: ${reasonOf(error)}`,
          )
        }
      }
    },
  }
}
