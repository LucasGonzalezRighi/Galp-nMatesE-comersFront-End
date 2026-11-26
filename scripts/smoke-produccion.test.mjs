import { describe, expect, it } from 'vitest'
import {
  CLOUDINARY_ORIGIN,
  cacheWarning,
  cloudinaryProductSlugs,
  countOptimizerLeaks,
  decodeEntities,
  extractImages,
  firstSrcsetCandidate,
  hasPreconnect,
  imageUrlToCheck,
} from './smoke-produccion.mjs'

/** Foto como la guarda el back. */
const PHOTO =
  'https://res.cloudinary.com/dnhgkx2p9/image/upload/galpon/productos/ffkj4qejvxw06ah8zb6c'

/** La ficha de producción con el bug: la foto de Cloudinary pasa por `/_next/image` (400). */
const BROKEN_IMG =
  '<img alt="Mate Torpedo Premium" decoding="async" data-nimg="fill" sizes="(min-width: 1024px) 50vw, 100vw" srcSet="/_next/image?url=https%3A%2F%2Fres.cloudinary.com%2Fdnhgkx2p9%2Fimage%2Fupload%2Fgalpon%2Fproductos%2Fffkj4qejvxw06ah8zb6c&amp;w=384&amp;q=75 384w, /_next/image?url=https%3A%2F%2Fres.cloudinary.com%2Fdnhgkx2p9%2Fimage%2Fupload%2Fgalpon%2Fproductos%2Fffkj4qejvxw06ah8zb6c&amp;w=640&amp;q=75 640w" src="/_next/image?url=https%3A%2F%2Fres.cloudinary.com%2Fdnhgkx2p9%2Fimage%2Fupload%2Fgalpon%2Fproductos%2Fffkj4qejvxw06ah8zb6c&amp;w=1920&amp;q=75"/>'

/** La misma foto con el arreglo: se le pide a Cloudinary, con comas dentro de cada dirección. */
const FIXED_IMG =
  '<img alt="Mate Torpedo Premium" srcset="https://res.cloudinary.com/dnhgkx2p9/image/upload/f_auto,q_auto:best,c_limit,w_384/galpon/productos/ffkj4qejvxw06ah8zb6c 384w, https://res.cloudinary.com/dnhgkx2p9/image/upload/f_auto,q_auto:best,c_limit,w_640/galpon/productos/ffkj4qejvxw06ah8zb6c 640w" src="https://res.cloudinary.com/dnhgkx2p9/image/upload/f_auto,q_auto:best,c_limit,w_1920/galpon/productos/ffkj4qejvxw06ah8zb6c">'

describe('decodeEntities', () => {
  it('traduce las entidades que escribe React en los atributos', () => {
    expect(decodeEntities('a&amp;b &quot;c&quot; &#x27;d&#x27; &#39;e&#39; &lt;f&gt;')).toBe(
      "a&b \"c\" 'd' 'e' <f>",
    )
  })

  it('deja como está una entidad que no conoce', () => {
    expect(decodeEntities('&nbsp;y&copy;')).toBe('&nbsp;y&copy;')
  })
})

describe('extractImages', () => {
  it('lee el src y el srcSet de React, sin entidades', () => {
    const [image] = extractImages(`<main>${BROKEN_IMG}</main>`)
    expect(image?.alt).toBe('Mate Torpedo Premium')
    expect(image?.srcset).toContain('&w=384&q=75 384w, ')
    expect(image?.src).toBe(
      '/_next/image?url=https%3A%2F%2Fres.cloudinary.com%2Fdnhgkx2p9%2Fimage%2Fupload%2Fgalpon%2Fproductos%2Fffkj4qejvxw06ah8zb6c&w=1920&q=75',
    )
  })

  it('devuelve una por etiqueta, en orden, aunque falten atributos', () => {
    expect(
      extractImages(`${FIXED_IMG}<p>texto</p><img alt='logo' src='/brand/galpon.png'>`),
    ).toEqual([
      expect.objectContaining({ alt: 'Mate Torpedo Premium' }),
      { alt: 'logo', src: '/brand/galpon.png', srcset: null },
    ])
  })

  it('sin fotos, devuelve una lista vacía', () => {
    expect(extractImages('<main><picture></picture></main>')).toEqual([])
  })
})

describe('firstSrcsetCandidate', () => {
  it('toma la dirección del primer candidato', () => {
    expect(firstSrcsetCandidate('/a.webp 384w, /b.webp 640w')).toBe('/a.webp')
  })

  it('no corta en las comas de las transformaciones de Cloudinary', () => {
    const [image] = extractImages(FIXED_IMG)
    expect(firstSrcsetCandidate(image?.srcset ?? '')).toBe(
      'https://res.cloudinary.com/dnhgkx2p9/image/upload/f_auto,q_auto:best,c_limit,w_384/galpon/productos/ffkj4qejvxw06ah8zb6c',
    )
  })

  it('con un solo candidato sin descriptor, o vacío', () => {
    expect(firstSrcsetCandidate('  /solo.jpg  ')).toBe('/solo.jpg')
    expect(firstSrcsetCandidate('   ')).toBeNull()
  })
})

describe('imageUrlToCheck', () => {
  const page = 'https://galponmates.com.ar/producto/mate-torpedo-premium'

  it('resuelve el primer candidato del srcset contra la página', () => {
    const [image] = extractImages(BROKEN_IMG)
    expect(imageUrlToCheck(image ?? { src: null, srcset: null }, page)).toBe(
      'https://galponmates.com.ar/_next/image?url=https%3A%2F%2Fres.cloudinary.com%2Fdnhgkx2p9%2Fimage%2Fupload%2Fgalpon%2Fproductos%2Fffkj4qejvxw06ah8zb6c&w=384&q=75',
    )
  })

  it('sin srcset usa el src', () => {
    expect(imageUrlToCheck({ src: '/brand/galpon.png', srcset: null }, page)).toBe(
      'https://galponmates.com.ar/brand/galpon.png',
    )
  })

  it('no pide las data: ni una foto sin dirección', () => {
    expect(imageUrlToCheck({ src: 'data:image/png;base64,AAAA', srcset: null }, page)).toBeNull()
    expect(imageUrlToCheck({ src: null, srcset: null }, page)).toBeNull()
  })
})

describe('countOptimizerLeaks', () => {
  it('cuenta las fotos externas pasadas por /_next/image (el bug publicado)', () => {
    expect(countOptimizerLeaks(BROKEN_IMG)).toBe(3)
  })

  it('no cuenta las fotos de Cloudinary pedidas directo ni las locales optimizadas', () => {
    expect(
      countOptimizerLeaks(`${FIXED_IMG}<img src="/_next/image?url=%2Fmock-images%2Fa.jpg&w=640">`),
    ).toBe(0)
  })
})

describe('cloudinaryProductSlugs', () => {
  it('deja los productos con foto principal de Cloudinary, en el orden de la API', () => {
    const page = {
      items: [
        {
          slug: 'mate-imperial-premium',
          mainImage: { url: '/mock-images/mate-imperial-premium.jpg' },
        },
        { slug: 'mate-torpedo-premium', mainImage: { url: PHOTO } },
        { slug: 'sin-foto', mainImage: null },
        { slug: 'mate-imperial-termico', mainImage: { url: `${PHOTO}2` } },
        { slug: 'otro-servidor', mainImage: { url: 'https://res.cloudinary.com.example.com/x' } },
      ],
    }
    expect(cloudinaryProductSlugs(page)).toEqual(['mate-torpedo-premium', 'mate-imperial-termico'])
  })

  it('devuelve como mucho 5 (o los que se pidan)', () => {
    const items = Array.from({ length: 8 }, (_, index) => ({
      slug: `p-${String(index)}`,
      mainImage: { url: PHOTO },
    }))
    expect(cloudinaryProductSlugs({ items })).toHaveLength(5)
    expect(cloudinaryProductSlugs({ items }, 2)).toEqual(['p-0', 'p-1'])
  })

  it('una respuesta sin items no tiene fichas', () => {
    expect(cloudinaryProductSlugs({})).toEqual([])
  })
})

describe('hasPreconnect', () => {
  it('lo encuentra en la cabecera Link, junto a las precargas de Next', () => {
    const header =
      '</_next/static/media/manrope.woff2>; rel=preload; as="font"; crossorigin=""; type="font/woff2", <https://res.cloudinary.com>; rel=preconnect'
    expect(hasPreconnect(header, CLOUDINARY_ORIGIN)).toBe(true)
  })

  it('acepta rel entre comillas', () => {
    expect(hasPreconnect('<https://res.cloudinary.com>; rel="preconnect"', CLOUDINARY_ORIGIN)).toBe(
      true,
    )
  })

  it('sin la cabecera, o con un preload o un preconnect a otro origen, no está', () => {
    expect(hasPreconnect(null, CLOUDINARY_ORIGIN)).toBe(false)
    expect(
      hasPreconnect(
        '</_next/static/media/manrope.woff2>; rel=preload; as="font"',
        CLOUDINARY_ORIGIN,
      ),
    ).toBe(false)
    expect(hasPreconnect('<https://example.com>; rel=preconnect', CLOUDINARY_ORIGIN)).toBe(false)
    expect(hasPreconnect('<https://res.cloudinary.com>; rel=preload', CLOUDINARY_ORIGIN)).toBe(
      false,
    )
  })
})

describe('cacheWarning', () => {
  it('sin aviso si salió de la caché en 1 s o menos', () => {
    expect(cacheWarning({ cache: 'HIT', ms: 120 })).toBeNull()
    expect(cacheWarning({ cache: 'HIT', ms: 1000 })).toBeNull()
  })

  it('avisa si no salió de la caché', () => {
    expect(cacheWarning({ cache: 'STALE', ms: 200 })).toBe(
      'la segunda visita no salió de la caché (x-nextjs-cache: STALE)',
    )
    expect(cacheWarning({ cache: null, ms: 200 })).toBe(
      'la segunda visita no salió de la caché (x-nextjs-cache: sin cabecera)',
    )
  })

  it('avisa si tardó más de 1 s, y junta los dos avisos', () => {
    expect(cacheWarning({ cache: 'HIT', ms: 1500.4 })).toBe('la segunda visita tardó 1500 ms')
    expect(cacheWarning({ cache: 'MISS', ms: 3210 })).toBe(
      'la segunda visita no salió de la caché (x-nextjs-cache: MISS) y tardó 3210 ms',
    )
  })
})
