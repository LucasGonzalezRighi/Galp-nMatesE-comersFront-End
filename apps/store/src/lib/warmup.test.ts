import { afterEach, describe, expect, it, vi } from 'vitest'
import type { WarmupDeps } from './warmup'
import {
  createWarmup,
  MAX_WARMUP_PATHS,
  requestOwnPage,
  WARMUP_DELAY_MS,
  WARMUP_SETTLE_MS,
  warmupPathsFor,
} from './warmup'

/** Una página pedida por el calentamiento, que la prueba termina a mano. */
interface PendingPage {
  /** Termina bien, con el valor de `x-nextjs-cache` que respondió la tienda. */
  resolve: (cache?: string | null) => void
  /** Termina mal. */
  reject: (error: Error) => void
}

/** Deja correr todo lo que quedó pendiente en la cola de microtareas. */
async function settle(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 0))
}

/** Dobles de lo que el calentamiento le pide al servidor, con lo que hicieron anotado en orden. */
function fakeDeps(): WarmupDeps & { events: string[]; pages: Map<string, PendingPage> } {
  const events: string[] = []
  const pages = new Map<string, PendingPage>()
  return {
    events,
    pages,
    requestPage: (path) => {
      events.push(`pide ${path}`)
      return new Promise<string | null>((resolve, reject) => {
        pages.set(path, {
          resolve: (cache = 'MISS') => {
            resolve(cache)
          },
          reject,
        })
      })
    },
    expireTag: (tag) => {
      events.push(`vence ${tag}`)
    },
    wait: (ms) => {
      events.push(`espera ${String(ms)}`)
      return Promise.resolve()
    },
    log: (message) => {
      events.push(`log ${message}`)
    },
  }
}

/**
 * Lo que pasó después de la espera inicial del calentamiento, sin las esperas de
 * {@link WARMUP_SETTLE_MS} que siguen a cada página (las miran las pruebas de esa espera).
 */
function afterDelay(events: readonly string[]): string[] {
  expect(events[0]).toBe(`espera ${String(WARMUP_DELAY_MS)}`)
  return events.slice(1).filter((event) => !event.startsWith('espera '))
}

/** Las páginas pedidas, en orden. */
function requestedPages(events: readonly string[]): string[] {
  return events.filter((event) => event.startsWith('pide '))
}

/** Lo que quedó en el log, en orden. */
function logs(events: readonly string[]): string[] {
  return events.filter((event) => event.startsWith('log '))
}

/** Todo menos el log. */
function withoutLogs(events: readonly string[]): string[] {
  return events.filter((event) => !event.startsWith('log '))
}

/** Hace que cada página pedida responda sola, recién generada (`MISS`). */
function answerAlone<Deps extends WarmupDeps & { events: string[] }>(deps: Deps): Deps {
  deps.requestPage = (path) => {
    deps.events.push(`pide ${path}`)
    return Promise.resolve('MISS')
  }
  return deps
}

/** Deja las esperas en manos de la prueba: devuelve la lista de las que hay que terminar. */
function holdWaits(deps: WarmupDeps & { events: string[] }): (() => void)[] {
  const waits: (() => void)[] = []
  deps.wait = (ms) => {
    deps.events.push(`espera ${String(ms)}`)
    return new Promise((resolve) => {
      waits.push(resolve)
    })
  }
  return waits
}

describe('warmupPathsFor', () => {
  it.each([
    ['products', ['/', '/tienda']],
    ['categories', ['/', '/tienda']],
    ['settings', ['/', '/tienda']],
    ['combos', ['/']],
    ['reviews:featured', ['/']],
    ['product:mate-imperial-premium', ['/producto/mate-imperial-premium']],
    ['reviews:mate-imperial-premium', ['/producto/mate-imperial-premium']],
  ])('%s calienta %j', (tag, paths) => {
    expect(warmupPathsFor([tag])).toEqual(paths)
  })

  it('el contenido editable no calienta nada: se sirve lo anterior mientras se regenera', () => {
    expect(warmupPathsFor(['content:home', 'content:legal-terminos'])).toEqual([])
  })

  it('el aviso de un guardado del dashboard: inicio, tienda y la ficha, sin repetir', () => {
    const tags = ['products', 'product:mate-imperial-premium', 'categories', 'combos']

    expect(warmupPathsFor(tags)).toEqual(['/', '/tienda', '/producto/mate-imperial-premium'])
  })

  it('el aviso de un pedido (products y combos): inicio y tienda', () => {
    expect(warmupPathsFor(['products', 'combos'])).toEqual(['/', '/tienda'])
  })

  it('el inicio y la tienda van primero aunque la ficha venga antes', () => {
    expect(warmupPathsFor(['product:a', 'settings'])).toEqual(['/', '/tienda', '/producto/a'])
  })

  it('una etiqueta que no es de la tienda no arma ninguna dirección', () => {
    const tags = [
      'product:../admin',
      'product:Mate',
      'product:a/b',
      'product:a?b=1',
      'product:',
      'https://otro.sitio/',
      '//otro.sitio',
      'cualquiera',
      '',
    ]

    expect(warmupPathsFor(tags)).toEqual([])
  })

  it('un slug que no tiene la forma de uno del contrato no se calienta', () => {
    expect(warmupPathsFor(['product:-a', 'product:a--b', 'product:a-'])).toEqual([])
    expect(warmupPathsFor([`product:${'a'.repeat(81)}`])).toEqual([])
  })

  it(`nunca arma más de ${String(MAX_WARMUP_PATHS)} direcciones`, () => {
    const fichas = Array.from({ length: 49 }, (_, index) => `product:p${String(index)}`)

    const paths = warmupPathsFor(['products', ...fichas])

    expect(paths).toHaveLength(MAX_WARMUP_PATHS)
    expect(paths.slice(0, 3)).toEqual(['/', '/tienda', '/producto/p0'])
  })

  it('toda dirección es una ruta interna de la tienda', () => {
    const tags = ['products', 'product:mate-imperial-premium', 'reviews:mate-torpedo', 'combos']

    for (const path of warmupPathsFor(tags)) {
      expect(path).toMatch(/^\/(?:tienda|producto\/[a-z0-9-]+)?$/)
    }
  })
})

describe('createWarmup', () => {
  it('pide las páginas de a una, en orden, y recién cuando corre la tarea', async () => {
    const deps = fakeDeps()
    const task = createWarmup(deps).begin(['products', 'product:a'])

    expect(deps.events).toEqual([])
    const done = task()
    await settle()
    expect(afterDelay(deps.events)).toEqual(['pide /'])
    deps.pages.get('/')?.resolve()
    await settle()
    expect(afterDelay(deps.events)).toEqual(['pide /', 'pide /tienda'])
    deps.pages.get('/tienda')?.resolve()
    await settle()
    deps.pages.get('/producto/a')?.resolve()
    await done

    expect(afterDelay(deps.events)).toEqual(['pide /', 'pide /tienda', 'pide /producto/a'])
  })

  // Next decide si una etiqueta venció comparando dos relojes del proceso que pueden no coincidir
  // por unos milisegundos: un pedido pegado al aviso puede recibir la página anterior.
  it('espera antes de pedir la primera página, y una sola vez', async () => {
    const deps = fakeDeps()
    let finishDelay: () => void = () => undefined
    deps.wait = (ms) => {
      deps.events.push(`espera ${String(ms)}`)
      return new Promise((resolve) => {
        finishDelay = resolve
      })
    }

    const done = createWarmup(deps).begin(['products'])()
    await settle()
    expect(deps.events).toEqual([`espera ${String(WARMUP_DELAY_MS)}`])

    finishDelay()
    await settle()
    deps.pages.get('/')?.resolve()
    await settle()
    deps.pages.get('/tienda')?.resolve()
    await done

    // Las esperas de después de cada página corren aparte (esta prueba no las termina nunca): la
    // página siguiente no las espera.
    expect(deps.events).toEqual([
      `espera ${String(WARMUP_DELAY_MS)}`,
      'pide /',
      `espera ${String(WARMUP_SETTLE_MS)}`,
      'pide /tienda',
      `espera ${String(WARMUP_SETTLE_MS)}`,
    ])
  })

  it('sin páginas para calentar no espera ni pide nada', async () => {
    const deps = fakeDeps()

    await createWarmup(deps).begin(['content:home'])()

    expect(deps.events).toEqual([])
  })

  it('una página que falla se anota en el log y sigue con la próxima', async () => {
    const deps = fakeDeps()
    const done = createWarmup(deps).begin(['products'])()
    await settle()

    deps.pages.get('/')?.reject(new Error('se cortó la conexión'))
    await settle()
    deps.pages.get('/tienda')?.resolve()

    await expect(done).resolves.toBeUndefined()
    expect(afterDelay(deps.events)).toEqual([
      'pide /',
      'log No se pudo calentar la página / después de regenerar la caché: se cortó la conexión',
      'pide /tienda',
    ])
  })

  it('un pedido que tira en vez de rechazar tampoco rompe la tarea', async () => {
    const deps = fakeDeps()
    deps.requestPage = () => {
      throw new Error('sin puerto')
    }

    await expect(createWarmup(deps).begin(['combos'])()).resolves.toBeUndefined()
    expect(afterDelay(deps.events)).toEqual([
      'log No se pudo calentar la página / después de regenerar la caché: sin puerto',
    ])
  })

  it.each(['MISS', 'HIT', null])(
    'una página que responde x-nextjs-cache %s sigue con la próxima',
    async (cache) => {
      const deps = fakeDeps()
      const done = createWarmup(deps).begin(['products'])()
      await settle()

      deps.pages.get('/')?.resolve(cache)
      await settle()
      deps.pages.get('/tienda')?.resolve()
      await done

      expect(afterDelay(deps.events)).toEqual(['pide /', 'pide /tienda'])
    },
  )

  it('si una página sale vencida del caché (STALE) corta el calentamiento y lo deja en el log', async () => {
    const deps = fakeDeps()
    const done = createWarmup(deps).begin(['products', 'product:a'])()
    await settle()

    deps.pages.get('/')?.resolve('STALE')
    await done

    expect(requestedPages(deps.events)).toEqual(['pide /'])
    expect(logs(deps.events).at(-1)).toBe(
      'log El calentamiento recibió la página / vencida (x-nextjs-cache: STALE) en vez de recién generada y se corta: revisá el reloj del servidor.',
    )
  })

  it('un aviso nuevo corta el calentamiento anterior entre página y página', async () => {
    const deps = fakeDeps()
    const warmup = createWarmup(deps)
    const first = warmup.begin(['products', 'product:a'])()
    await settle()
    deps.pages.get('/')?.resolve()
    await settle()
    expect(requestedPages(deps.events)).toEqual(['pide /', 'pide /tienda'])

    // Llega otro aviso con `/tienda` en vuelo: el primero no sigue con la ficha.
    const second = warmup.begin(['content:home'])()
    deps.pages.get('/tienda')?.resolve()
    await Promise.all([first, second])

    expect(requestedPages(deps.events)).toEqual(['pide /', 'pide /tienda'])
  })

  it('un calentamiento cortado deja en el log las páginas que quedaron sin calentar', async () => {
    const deps = fakeDeps()
    const warmup = createWarmup(deps)
    const first = warmup.begin(['products', 'product:a', 'product:b'])()
    await settle()

    const second = warmup.begin(['combos'])()
    deps.pages.get('/')?.resolve()
    await Promise.all([first, second])

    expect(logs(deps.events)).toContain(
      'log El calentamiento se cortó porque llegó otro aviso: quedaron sin calentar /tienda, /producto/a, /producto/b (las genera la próxima visita).',
    )
  })

  it('si la página en vuelo era la última, no hay nada cortado que anotar', async () => {
    const deps = fakeDeps()
    const warmup = createWarmup(deps)
    const first = warmup.begin(['combos'])()
    await settle()

    const second = warmup.begin(['products'])()
    deps.pages.get('/')?.resolve()
    await Promise.all([first, second])

    expect(logs(deps.events).filter((log) => log.includes('se cortó'))).toEqual([])
  })

  // Dos guardados seguidos del dashboard, o un aviso por evento del backend: el segundo llega
  // dentro del segundo de espera del primero, sin ninguna página en vuelo.
  it('un aviso que llega antes de que empiece el anterior se lleva sus páginas: se calientan las de los dos', async () => {
    const deps = answerAlone(fakeDeps())
    const warmup = createWarmup(deps)
    const first = warmup.begin(['products', 'product:a'])
    const second = warmup.begin(['products', 'product:b'])

    await first()
    expect(deps.events).toEqual([])
    await second()

    expect(afterDelay(deps.events)).toEqual([
      'pide /',
      'pide /tienda',
      'pide /producto/a',
      'pide /producto/b',
    ])
  })

  it('un aviso que llega durante la espera del anterior se lleva sus páginas y las pide después de su propia espera', async () => {
    const deps = answerAlone(fakeDeps())
    const waits = holdWaits(deps)
    const warmup = createWarmup(deps)

    const first = warmup.begin(['product:a'])()
    await settle()
    const second = warmup.begin(['product:b'])()
    await settle()
    expect(waits).toHaveLength(2)

    // Termina la espera del primero: no pide nada, ni lo suyo. Recién pasó un rato del segundo.
    waits[0]?.()
    await first
    expect(requestedPages(deps.events)).toEqual([])

    waits[1]?.()
    await second
    expect(requestedPages(deps.events)).toEqual(['pide /producto/a', 'pide /producto/b'])
    expect(logs(deps.events)).toEqual([])
  })

  it('un aviso que no calienta nada no le saca las páginas al anterior que todavía no empezó', async () => {
    const deps = answerAlone(fakeDeps())
    const waits = holdWaits(deps)
    const warmup = createWarmup(deps)

    const first = warmup.begin(['products', 'product:a'])()
    await settle()
    const second = warmup.begin(['content:home'])()
    await settle()
    for (const finish of waits) finish()
    await Promise.all([first, second])

    expect(requestedPages(deps.events)).toEqual(['pide /', 'pide /tienda', 'pide /producto/a'])
  })

  it('tres avisos seguidos: las páginas de los tres, sin repetir y con el inicio y la tienda primero', async () => {
    const deps = answerAlone(fakeDeps())
    const warmup = createWarmup(deps)
    const tasks = [
      warmup.begin(['product:a']),
      warmup.begin(['combos', 'product:b']),
      warmup.begin(['products', 'product:a']),
    ]

    for (const task of tasks) await task()

    expect(afterDelay(deps.events)).toEqual([
      'pide /',
      'pide /tienda',
      'pide /producto/a',
      'pide /producto/b',
    ])
  })

  it(`las páginas de varios avisos juntos tampoco pasan de ${String(MAX_WARMUP_PATHS)}`, async () => {
    const deps = answerAlone(fakeDeps())
    const warmup = createWarmup(deps)
    const fichas = (from: number): string[] =>
      Array.from({ length: 8 }, (_, index) => `product:p${String(from + index)}`)
    const first = warmup.begin(fichas(0))
    const second = warmup.begin(['products', ...fichas(8)])

    await first()
    await second()

    const pages = requestedPages(deps.events)
    expect(pages).toHaveLength(MAX_WARMUP_PATHS)
    expect(pages.slice(0, 3)).toEqual(['pide /', 'pide /tienda', 'pide /producto/p0'])
    expect(pages.at(-1)).toBe('pide /producto/p9')
  })

  it('las páginas que ya se pidieron no se vuelven a pedir con el aviso siguiente', async () => {
    const deps = answerAlone(fakeDeps())
    const warmup = createWarmup(deps)
    await warmup.begin(['products', 'product:a'])()
    // Pasa el rato en que Next guarda la última página.
    await settle()
    deps.events.length = 0

    await warmup.begin(['content:home'])()
    expect(deps.events).toEqual([])

    await warmup.begin(['product:b'])()
    expect(afterDelay(deps.events)).toEqual(['pide /producto/b'])
  })

  it('las páginas que quedaron sin pedir después de un STALE tampoco pasan al aviso siguiente', async () => {
    const deps = fakeDeps()
    const warmup = createWarmup(deps)
    const first = warmup.begin(['products', 'product:a'])()
    await settle()
    deps.pages.get('/')?.resolve('STALE')
    await first
    await settle()
    deps.events.length = 0

    const second = warmup.begin(['product:b'])()
    await settle()
    deps.pages.get('/producto/b')?.resolve()
    await second

    expect(afterDelay(deps.events)).toEqual(['pide /producto/b'])
  })

  // Si `after` no llega a correr la tarea de un aviso, sus páginas no quedan anotadas para siempre.
  it('un aviso cuya tarea nunca corre no le deja páginas al siguiente', async () => {
    const deps = answerAlone(fakeDeps())
    const warmup = createWarmup(deps)
    warmup.begin(['products', 'product:a'])

    await warmup.begin(['product:b'])()

    expect(afterDelay(deps.events)).toEqual(['pide /producto/b'])
  })

  // Next fecha la página guardada cuando termina de generarla, no cuando leyó los datos: un render
  // en vuelo al llegar un aviso puede guardar datos viejos como si fueran nuevos.
  it('si llega un aviso con una página en vuelo, espera a que termine y vuelve a vencer sus etiquetas', async () => {
    const deps = fakeDeps()
    const warmup = createWarmup(deps)
    const first = warmup.begin(['products'])()
    await settle()
    expect(afterDelay(deps.events)).toEqual(['pide /'])

    const second = warmup.begin(['products', 'product:a', 'content:home'])()
    await settle()
    // Todavía no venció nada: la página en vuelo no terminó de guardarse.
    expect(afterDelay(deps.events)).toEqual(['pide /'])

    deps.pages.get('/')?.resolve()
    await Promise.all([first, second])

    expect(withoutLogs(deps.events)).toEqual([
      `espera ${String(WARMUP_DELAY_MS)}`,
      'pide /',
      `espera ${String(WARMUP_SETTLE_MS)}`,
      'vence products',
      'vence product:a',
      'vence content:home',
    ])
  })

  // Next guarda la página un instante después de responderla: un aviso que cae en ese instante
  // (llegan en ráfaga, uno por evento del backend) también puede quedar pisado por un render que
  // leyó lo anterior.
  it('un aviso que llega justo después de que terminó una página también vuelve a vencer sus etiquetas', async () => {
    const deps = answerAlone(fakeDeps())
    const waits = holdWaits(deps)
    const warmup = createWarmup(deps)
    const first = warmup.begin(['combos'])()
    await settle()
    waits[0]?.()
    await first
    expect(requestedPages(deps.events)).toEqual(['pide /'])

    // 0 ms después de que se resolvió el pedido de la página.
    const second = warmup.begin(['products'])()
    await settle()
    // Todavía no venció nada: Next puede no haber terminado de guardar la página.
    expect(deps.events).not.toContain('vence products')
    for (const finish of waits.slice(1)) finish()
    await second

    expect(deps.events).toContain('vence products')
    expect(requestedPages(deps.events)).toEqual(['pide /'])
  })

  it(`un aviso que llega cuando ya pasaron ${String(WARMUP_SETTLE_MS)} ms del final de la página vuelve a calentar`, async () => {
    const deps = answerAlone(fakeDeps())
    const waits = holdWaits(deps)
    const warmup = createWarmup(deps)
    const first = warmup.begin(['combos'])()
    await settle()
    waits[0]?.()
    await first
    // Termina el rato en que Next guarda la página.
    for (const finish of waits) finish()
    await settle()

    const second = warmup.begin(['product:a'])()
    await settle()
    for (const finish of waits) finish()
    await second

    expect(requestedPages(deps.events)).toEqual(['pide /', 'pide /producto/a'])
    expect(deps.events.filter((event) => event.startsWith('vence '))).toEqual([])
  })

  it('el aviso que pisó a una página en vuelo deja en el log que no calienta', async () => {
    const deps = fakeDeps()
    const warmup = createWarmup(deps)
    const first = warmup.begin(['combos'])()
    await settle()
    const second = warmup.begin(['products', 'product:a'])()

    deps.pages.get('/')?.resolve()
    await Promise.all([first, second])

    expect(deps.events.at(-1)).toBe(
      'log Llegó un aviso mientras se calentaba una página: se volvieron a vencer sus etiquetas y no se calienta nada más hasta el próximo aviso.',
    )
  })

  it('el aviso que pisó a una página en vuelo no calienta: su vencimiento se aplica al terminar', async () => {
    const deps = fakeDeps()
    const warmup = createWarmup(deps)
    const first = warmup.begin(['products'])()
    await settle()
    const second = warmup.begin(['product:a'])()

    deps.pages.get('/')?.resolve()
    await Promise.all([first, second])

    expect(requestedPages(deps.events)).toEqual(['pide /'])
  })

  it('también vuelve a vencer si la página en vuelo falló', async () => {
    const deps = fakeDeps()
    const warmup = createWarmup(deps)
    const first = warmup.begin(['combos'])()
    await settle()
    const second = warmup.begin(['products'])()

    deps.pages.get('/')?.reject(new Error('timeout'))
    await Promise.all([first, second])

    expect(deps.events).toContain('vence products')
  })

  it('después de un aviso que pisó a otro, el siguiente vuelve a calentar', async () => {
    const deps = fakeDeps()
    const warmup = createWarmup(deps)
    const first = warmup.begin(['combos'])()
    await settle()
    const second = warmup.begin(['products'])()
    deps.pages.get('/')?.resolve()
    await Promise.all([first, second])
    deps.events.length = 0

    const third = warmup.begin(['product:a'])()
    await settle()
    deps.pages.get('/producto/a')?.resolve()
    await third

    expect(afterDelay(deps.events)).toEqual(['pide /producto/a'])
  })

  it('si volver a vencer falla, queda en el log y la tarea no rechaza', async () => {
    const deps = fakeDeps()
    deps.expireTag = () => {
      throw new Error('fuera de un pedido')
    }
    const warmup = createWarmup(deps)
    const first = warmup.begin(['combos'])()
    await settle()
    const second = warmup.begin(['products'])()
    deps.pages.get('/')?.resolve()

    await expect(Promise.all([first, second])).resolves.toBeDefined()
    expect(deps.events.at(-1)).toBe(
      'log No se pudo completar el calentamiento después de regenerar la caché: fuera de un pedido',
    )
  })
})

describe('requestOwnPage', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('pide la página al propio servidor y devuelve su x-nextjs-cache', async () => {
    const fetchMock = vi.fn(() =>
      Promise.resolve(new Response('<html></html>', { headers: { 'x-nextjs-cache': 'MISS' } })),
    )
    vi.stubGlobal('fetch', fetchMock)

    await expect(requestOwnPage('/producto/mate-imperial', '10000')).resolves.toBe('MISS')
    expect(fetchMock).toHaveBeenCalledExactlyOnceWith(
      'http://127.0.0.1:10000/producto/mate-imperial',
      expect.objectContaining({ cache: 'no-store', redirect: 'manual' }),
    )
  })

  it('sin la cabecera devuelve null', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.resolve(new Response('', { status: 404 }))),
    )

    await expect(requestOwnPage('/producto/no-existe', '4460')).resolves.toBeNull()
  })

  it.each([undefined, '', 'abc', '80/../x', '123456', '4460@otro.sitio'])(
    'con el puerto %j no pide nada',
    async (port) => {
      const fetchMock = vi.fn()
      vi.stubGlobal('fetch', fetchMock)

      await expect(requestOwnPage('/', port)).rejects.toThrow(
        'no se sabe en qué puerto escucha la tienda (PORT)',
      )
      expect(fetchMock).not.toHaveBeenCalled()
    },
  )

  it.each(['tienda', '//otro.sitio/', '@otro.sitio/', 'https://otro.sitio/'])(
    'con %j, que no es una ruta interna, no pide nada',
    async (path) => {
      const fetchMock = vi.fn()
      vi.stubGlobal('fetch', fetchMock)

      await expect(requestOwnPage(path, '4460')).rejects.toThrow('no es una ruta interna')
      expect(fetchMock).not.toHaveBeenCalled()
    },
  )

  it('una página que responde 5xx es un error', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.resolve(new Response('', { status: 503 }))),
    )

    await expect(requestOwnPage('/', '4460')).rejects.toThrow('respondió 503')
  })
})
