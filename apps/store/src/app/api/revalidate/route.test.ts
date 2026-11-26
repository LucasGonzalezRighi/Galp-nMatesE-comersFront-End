import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { WARMUP_DELAY_MS, WARMUP_SETTLE_MS } from '@/lib/warmup'

/** Etiquetas que se mandaron a regenerar en cada prueba. */
const revalidated = vi.hoisted(() => ({ tags: [] as string[] }))

/** Lo que la ruta dejó para después de responder (`after`), y si `after` tiene que fallar. */
const scheduled = vi.hoisted(() => ({ tasks: [] as (() => Promise<void>)[], broken: false }))

vi.mock('next/cache', () => ({
  revalidateTag: (tag: string) => {
    revalidated.tags.push(tag)
  },
}))
vi.mock('next/server', () => ({
  after: (task: () => Promise<void>) => {
    if (scheduled.broken) throw new Error('after() no anda sin waitUntil')
    scheduled.tasks.push(task)
  },
}))
vi.mock('@/lib/env', () => ({ getStoreEnv: () => ({ revalidateSecret: SECRET }) }))

const SECRET = 's'.repeat(32)

const { POST } = await import('./route')

/** Pedido al webhook con el secreto correcto y el cuerpo indicado. */
function webhook(body: BodyInit, headers: Record<string, string> = {}): Request {
  return new Request('http://localhost:3000/api/revalidate', {
    method: 'POST',
    headers: { 'x-revalidate-secret': SECRET, 'content-type': 'application/json', ...headers },
    body,
  })
}

/** Un cuerpo que llega en pedazos, sin `Content-Length`. */
function streamOf(text: string, chunkSize: number): ReadableStream<Uint8Array> {
  const bytes = new TextEncoder().encode(text)
  let offset = 0
  return new ReadableStream({
    pull(controller) {
      if (offset >= bytes.length) {
        controller.close()
        return
      }
      controller.enqueue(bytes.slice(offset, offset + chunkSize))
      offset += chunkSize
    },
  })
}

/** Puerto en el que "escucha" la tienda durante las pruebas (`next start` lo deja en `PORT`). */
const PORT = '4460'

/** Las direcciones que pidió el calentamiento, en orden. */
const requested: string[] = []

/** Lo que el calentamiento escribió en el log del servidor. */
const logged: string[] = []

/** Arranca lo que quedó para después de responder, como hace Next al cerrar el pedido. */
function startScheduled(): Promise<unknown> {
  return Promise.all(scheduled.tasks.splice(0).map((task) => task()))
}

/** Corre hasta el final lo que quedó para después de responder, con la espera inicial incluida. */
async function runScheduled(): Promise<void> {
  const done = startScheduled()
  await vi.advanceTimersByTimeAsync(WARMUP_DELAY_MS)
  await done
}

beforeEach(() => {
  vi.useFakeTimers()
  revalidated.tags = []
  scheduled.tasks = []
  scheduled.broken = false
  requested.length = 0
  logged.length = 0
  vi.stubEnv('PORT', PORT)
  vi.stubGlobal(
    'fetch',
    vi.fn((input: string | URL | Request) => {
      requested.push(input instanceof Request ? input.url : String(input))
      return Promise.resolve(new Response('<html></html>'))
    }),
  )
  vi.spyOn(process.stderr, 'write').mockImplementation((chunk) => {
    logged.push(String(chunk))
    return true
  })
})

afterEach(async () => {
  // El calentamiento es uno solo por proceso y deja cada página "en vuelo" un rato después de
  // que llega (WARMUP_SETTLE_MS): ese rato tiene que pasar antes de la prueba siguiente.
  await vi.runOnlyPendingTimersAsync()
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  vi.useRealTimers()
})

describe('POST /api/revalidate', () => {
  it('sin el secreto responde 401', async () => {
    const response = await POST(webhook('{"tags":["products"]}', { 'x-revalidate-secret': 'x' }))

    expect(response.status).toBe(401)
    expect(revalidated.tags).toEqual([])
  })

  it('regenera las etiquetas válidas', async () => {
    const response = await POST(webhook('{"tags":["products","settings","products"]}'))

    expect(response.status).toBe(200)
    await expect(response.json()).resolves.toEqual({ revalidated: ['products', 'settings'] })
    expect(revalidated.tags).toEqual(['products', 'settings'])
  })

  it('un cuerpo de más de 8 kB responde 413 sin regenerar nada', async () => {
    const big = JSON.stringify({ tags: ['products'], relleno: 'x'.repeat(8 * 1024) })
    const response = await POST(webhook(big))

    expect(response.status).toBe(413)
    expect(revalidated.tags).toEqual([])
  })

  it('también sin Content-Length: corta al pasar los 8 kB', async () => {
    const big = JSON.stringify({ tags: ['products'], relleno: 'x'.repeat(8 * 1024) })
    const request = new Request('http://localhost:3000/api/revalidate', {
      method: 'POST',
      headers: { 'x-revalidate-secret': SECRET },
      body: streamOf(big, 1024),
      duplex: 'half',
    } as RequestInit)

    expect(request.headers.get('content-length')).toBeNull()
    expect((await POST(request)).status).toBe(413)
  })

  it('un cuerpo de 8 kB justos se acepta', async () => {
    const base = '{"tags":["products"],"relleno":""}'
    const exact = base.replace('""', `"${'x'.repeat(8 * 1024 - base.length)}"`)
    expect(new TextEncoder().encode(exact).length).toBe(8 * 1024)

    expect((await POST(webhook(exact))).status).toBe(200)
  })

  it('una etiqueta de más de 100 caracteres responde 422', async () => {
    const tag = `product:${'a'.repeat(93)}`
    const response = await POST(webhook(JSON.stringify({ tags: [tag] })))

    expect(response.status).toBe(422)
    expect(revalidated.tags).toEqual([])
  })

  it('un JSON roto responde 422', async () => {
    expect((await POST(webhook('{"tags":'))).status).toBe(422)
  })
})

describe('POST /api/revalidate: calentamiento de las páginas', () => {
  /** Aviso de un guardado de producto del dashboard. */
  const SAVED_PRODUCT = ['products', 'product:mate-imperial-premium', 'categories', 'combos']

  /** Dirección de una página en el propio servidor. */
  const own = (path: string): string => `http://127.0.0.1:${PORT}${path}`

  it('responde sin haber pedido ninguna página: el calentamiento queda para después', async () => {
    const response = await POST(webhook(JSON.stringify({ tags: SAVED_PRODUCT })))

    expect(response.status).toBe(200)
    expect(scheduled.tasks).toHaveLength(1)
    expect(requested).toEqual([])
  })

  it('no pide la primera página pegada al aviso: espera un segundo', async () => {
    await POST(webhook('{"tags":["combos"]}'))
    const done = startScheduled()

    await vi.advanceTimersByTimeAsync(WARMUP_DELAY_MS - 1)
    expect(requested).toEqual([])
    await vi.advanceTimersByTimeAsync(1)
    await done

    expect(requested).toEqual([own('/')])
  })

  it('si la tienda entrega una página vencida (STALE), no sigue con las demás', async () => {
    vi.mocked(fetch).mockResolvedValue(
      new Response('<html></html>', { headers: { 'x-nextjs-cache': 'STALE' } }),
    )

    await POST(webhook(JSON.stringify({ tags: SAVED_PRODUCT })))
    await runScheduled()

    expect(fetch).toHaveBeenCalledExactlyOnceWith(own('/'), expect.anything())
    expect(logged).toEqual([
      'El calentamiento recibió la página / vencida (x-nextjs-cache: STALE) en vez de recién generada y se corta: revisá el reloj del servidor.\n',
    ])
  })

  it('después de responder pide el inicio, la tienda y la ficha del aviso', async () => {
    await POST(webhook(JSON.stringify({ tags: SAVED_PRODUCT })))
    await runScheduled()

    expect(requested).toEqual([own('/'), own('/tienda'), own('/producto/mate-imperial-premium')])
  })

  it.each([
    [['products'], ['/', '/tienda']],
    [
      ['products', 'combos'],
      ['/', '/tienda'],
    ],
    [['categories'], ['/', '/tienda']],
    [['settings'], ['/', '/tienda']],
    [['combos'], ['/']],
    [['product:mate-torpedo'], ['/producto/mate-torpedo']],
    [['reviews:mate-torpedo'], ['/producto/mate-torpedo']],
    [['content:home', 'content:faq'], []],
  ])('con %j calienta %j', async (tags, paths) => {
    await POST(webhook(JSON.stringify({ tags })))
    await runScheduled()

    expect(requested).toEqual(paths.map(own))
  })

  it('pide las páginas sin seguir redirecciones y sin caché', async () => {
    await POST(webhook('{"tags":["combos"]}'))
    await runScheduled()

    expect(fetch).toHaveBeenCalledExactlyOnceWith(
      own('/'),
      expect.objectContaining({ cache: 'no-store', redirect: 'manual' }),
    )
  })

  it('con el secreto inválido no calienta nada', async () => {
    const response = await POST(
      webhook(JSON.stringify({ tags: SAVED_PRODUCT }), { 'x-revalidate-secret': 'x'.repeat(32) }),
    )
    await runScheduled()

    expect(response.status).toBe(401)
    expect(scheduled.tasks).toEqual([])
    expect(requested).toEqual([])
  })

  it.each([
    ['una etiqueta que no es de la tienda', '{"tags":["products","product:../../api/v1/admin"]}'],
    ['una dirección en lugar de una etiqueta', '{"tags":["https://otro.sitio/"]}'],
    ['un JSON roto', '{"tags":'],
    ['sin etiquetas', '{"tags":[]}'],
  ])('con %s responde 422 y no calienta nada', async (_caso, body) => {
    const response = await POST(webhook(body))
    await runScheduled()

    expect(response.status).toBe(422)
    expect(revalidated.tags).toEqual([])
    expect(requested).toEqual([])
  })

  it('la dirección del aviso no decide a quién se le pide: siempre al propio servidor', async () => {
    const request = new Request('http://otro.sitio:8080/api/revalidate', {
      method: 'POST',
      headers: {
        'x-revalidate-secret': SECRET,
        'x-forwarded-host': 'otro.sitio',
        origin: 'http://otro.sitio',
      },
      body: '{"tags":["products"]}',
    })

    await POST(request)
    await runScheduled()

    expect(requested).toEqual([own('/'), own('/tienda')])
  })

  it('si una página falla, la respuesta sigue siendo el 200 de siempre y queda en el log', async () => {
    vi.mocked(fetch).mockRejectedValue(new Error('fetch failed'))

    const response = await POST(webhook('{"tags":["products"]}'))
    await expect(runScheduled()).resolves.toBeUndefined()

    expect(response.status).toBe(200)
    await expect(response.json()).resolves.toEqual({ revalidated: ['products'] })
    expect(revalidated.tags).toEqual(['products'])
    expect(logged).toEqual([
      'No se pudo calentar la página / después de regenerar la caché: fetch failed\n',
      'No se pudo calentar la página /tienda después de regenerar la caché: fetch failed\n',
    ])
  })

  it('una página que responde 500 queda en el log', async () => {
    vi.mocked(fetch).mockResolvedValue(new Response('', { status: 500 }))

    await POST(webhook('{"tags":["combos"]}'))
    await runScheduled()

    expect(logged).toEqual([
      'No se pudo calentar la página / después de regenerar la caché: respondió 500\n',
    ])
  })

  it('una ficha que ya no existe (404) no es un error', async () => {
    vi.mocked(fetch).mockResolvedValue(new Response('', { status: 404 }))

    await POST(webhook('{"tags":["product:mate-borrado"]}'))
    await runScheduled()

    expect(fetch).toHaveBeenCalledExactlyOnceWith(own('/producto/mate-borrado'), expect.anything())
    expect(logged).toEqual([])
  })

  it('si after() falla, la respuesta sigue siendo el 200 de siempre', async () => {
    scheduled.broken = true

    const response = await POST(webhook('{"tags":["products"]}'))

    expect(response.status).toBe(200)
    await expect(response.json()).resolves.toEqual({ revalidated: ['products'] })
    expect(revalidated.tags).toEqual(['products'])
    expect(requested).toEqual([])
    expect(logged).toEqual([
      'No se pudo programar el calentamiento después de regenerar la caché: after() no anda sin waitUntil\n',
    ])
  })

  it.each([
    ['sin PORT', undefined],
    ['con un PORT que no es un puerto', '80/../x'],
  ])('%s no pide nada y lo deja en el log', async (_caso, port) => {
    vi.stubEnv('PORT', port)

    const response = await POST(webhook('{"tags":["combos"]}'))
    await runScheduled()

    expect(response.status).toBe(200)
    expect(requested).toEqual([])
    expect(logged).toHaveLength(1)
    expect(logged[0]).toContain('no se sabe en qué puerto escucha la tienda (PORT)')
  })

  it('dos avisos seguidos sin ninguna página en vuelo: se calientan las páginas de los dos', async () => {
    await POST(webhook('{"tags":["products","product:mate-a"]}'))
    const first = startScheduled()
    await vi.advanceTimersByTimeAsync(300)
    await POST(webhook('{"tags":["products","product:mate-b"]}'))
    const second = startScheduled()

    // Al segundo del primer aviso todavía no se pide nada: del último pasaron 700 ms.
    await vi.advanceTimersByTimeAsync(WARMUP_DELAY_MS - 300)
    expect(requested).toEqual([])
    await vi.advanceTimersByTimeAsync(300)
    await Promise.all([first, second])

    expect(requested).toEqual(['/', '/tienda', '/producto/mate-a', '/producto/mate-b'].map(own))
    expect(logged).toEqual([])
  })

  it('un aviso que llega con una página en vuelo vuelve a vencer sus etiquetas cuando termina', async () => {
    let finishHome: (response: Response) => void = () => undefined
    vi.mocked(fetch).mockImplementationOnce((input) => {
      requested.push(input instanceof Request ? input.url : String(input))
      return new Promise<Response>((resolve) => {
        finishHome = resolve
      })
    })

    await POST(webhook('{"tags":["products"]}'))
    const first = startScheduled()
    await vi.advanceTimersByTimeAsync(WARMUP_DELAY_MS)
    expect(requested).toEqual([own('/')])

    // El segundo aviso llega mientras el inicio se está generando.
    await POST(webhook('{"tags":["products","product:mate-torpedo"]}'))
    const second = startScheduled()
    expect(revalidated.tags).toEqual(['products', 'products', 'product:mate-torpedo'])

    finishHome(new Response('<html></html>'))
    await vi.advanceTimersByTimeAsync(WARMUP_SETTLE_MS)
    await Promise.all([first, second])

    // Las del segundo aviso, otra vez: la página que estaba en vuelo pudo guardarse con lo viejo.
    expect(revalidated.tags).toEqual([
      'products',
      'products',
      'product:mate-torpedo',
      'products',
      'product:mate-torpedo',
    ])
    // Y ninguno de los dos siguió calentando.
    expect(requested).toEqual([own('/')])
    // Queda anotado lo que no se calentó: lo que le faltaba al primero y que el segundo no calienta.
    expect([...logged].sort()).toEqual([
      'El calentamiento se cortó porque llegó otro aviso: quedaron sin calentar /tienda (las genera la próxima visita).\n',
      'Llegó un aviso mientras se calentaba una página: se volvieron a vencer sus etiquetas y no se calienta nada más hasta el próximo aviso.\n',
    ])
  })
})
