import { describe, expect, it } from 'vitest'
import {
  CLOUDINARY_ORIGIN,
  CLOUDINARY_QUALITY,
  cloudinaryImageUrl,
  isCloudinaryUrl,
} from './cloudinary'

/** Foto como la guarda el back: sin versión ni extensión. */
const PHOTO =
  'https://res.cloudinary.com/dnhgkx2p9/image/upload/galpon/productos/ffkj4qejvxw06ah8zb6c'

/** Direcciones que no son de Cloudinary: fotos locales, de prueba y de otros servidores. */
const OTHER_URLS = [
  '/mock-images/mate-imperial-premium.jpg',
  '/brand/galpon-mark.png',
  'data:image/png;base64,iVBORw0KGgo=',
  'blob:http://localhost:5173/0b1f6c2e-5d1c-4a52-9c57-3b1f0a6f6c11',
  'https://example.com/image/upload/galpon/productos/foto.jpg',
  'http://res.cloudinary.com/dnhgkx2p9/image/upload/galpon/productos/foto',
  'https://res.cloudinary.com.example.com/dnhgkx2p9/image/upload/galpon/productos/foto',
  'https://res.cloudinary.com/dnhgkx2p9/video/upload/galpon/productos/video',
  'https://res.cloudinary.com/dnhgkx2p9/image/upload/',
  '',
]

describe('constantes', () => {
  it('el origen de las fotos', () => {
    expect(CLOUDINARY_ORIGIN).toBe('https://res.cloudinary.com')
  })

  it('la calidad de entrega es la automática más alta', () => {
    expect(CLOUDINARY_QUALITY).toBe('auto:best')
  })
})

describe('isCloudinaryUrl', () => {
  it.each([
    PHOTO,
    'https://res.cloudinary.com/otra-nube/image/upload/v1732650000/galpon/lineas/imperiales.jpg',
    'https://res.cloudinary.com/dnhgkx2p9/image/upload/f_auto,q_auto/galpon/productos/foto',
  ])('reconoce %s', (url) => {
    expect(isCloudinaryUrl(url)).toBe(true)
  })

  it.each(OTHER_URLS)('no reconoce "%s"', (url) => {
    expect(isCloudinaryUrl(url)).toBe(false)
  })
})

describe('cloudinaryImageUrl', () => {
  it('agrega formato automático, la mejor calidad y el ancho máximo sin agrandar', () => {
    expect(cloudinaryImageUrl(PHOTO, { width: 1080 })).toBe(
      'https://res.cloudinary.com/dnhgkx2p9/image/upload/f_auto,q_auto:best,c_limit,w_1080/galpon/productos/ffkj4qejvxw06ah8zb6c',
    )
  })

  it('usa la calidad de la constante', () => {
    expect(cloudinaryImageUrl(PHOTO, { width: 640 })).toContain(`,q_${CLOUDINARY_QUALITY},`)
  })

  it('admite pedir JPG fijo, para quien no negocia el formato', () => {
    expect(cloudinaryImageUrl(PHOTO, { width: 1200, format: 'jpg' })).toBe(
      'https://res.cloudinary.com/dnhgkx2p9/image/upload/f_jpg,q_auto:best,c_limit,w_1200/galpon/productos/ffkj4qejvxw06ah8zb6c',
    )
  })

  it('con versión y extensión, la transformación va antes de la versión', () => {
    expect(
      cloudinaryImageUrl(
        'https://res.cloudinary.com/otra-nube/image/upload/v1732650000/galpon/lineas/imperiales.jpg',
        { width: 384 },
      ),
    ).toBe(
      'https://res.cloudinary.com/otra-nube/image/upload/f_auto,q_auto:best,c_limit,w_384/v1732650000/galpon/lineas/imperiales.jpg',
    )
  })

  it.each(OTHER_URLS)('devuelve igual lo que no es de Cloudinary: "%s"', (url) => {
    expect(cloudinaryImageUrl(url, { width: 640 })).toBe(url)
  })

  it.each([
    'https://res.cloudinary.com/dnhgkx2p9/image/upload/f_auto,q_auto:best,c_limit,w_1080/galpon/productos/foto',
    'https://res.cloudinary.com/dnhgkx2p9/image/upload/w_300/v1732650000/galpon/productos/foto.jpg',
    'https://res.cloudinary.com/dnhgkx2p9/image/upload/c_fill,g_auto,ar_4:5/e_sharpen/galpon/productos/foto',
    'https://res.cloudinary.com/dnhgkx2p9/image/upload/t_miniatura/galpon/productos/foto',
    'https://res.cloudinary.com/dnhgkx2p9/image/upload/s--Ai4Znfl3--/galpon/productos/foto',
  ])('no transforma dos veces una foto que ya trae transformaciones o firma: %s', (url) => {
    expect(cloudinaryImageUrl(url, { width: 640 })).toBe(url)
  })

  it('transformar el resultado otra vez lo deja igual', () => {
    const once = cloudinaryImageUrl(PHOTO, { width: 828 })

    expect(cloudinaryImageUrl(once, { width: 1920 })).toBe(once)
  })

  it.each([
    'https://res.cloudinary.com/dnhgkx2p9/image/upload/w_300',
    'https://res.cloudinary.com/dnhgkx2p9/image/upload/v2/foto',
    'https://res.cloudinary.com/dnhgkx2p9/image/upload/galpon/w_300/foto',
  ])('un publicId que parece una transformación se transforma igual: %s', (url) => {
    expect(cloudinaryImageUrl(url, { width: 640 })).toContain(
      '/image/upload/f_auto,q_auto:best,c_limit,w_640/',
    )
  })

  it.each([0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY])(
    'rechaza un ancho que no es un entero mayor a 0: %s',
    (width) => {
      expect(() => cloudinaryImageUrl(PHOTO, { width })).toThrow(RangeError)
      expect(() => cloudinaryImageUrl('/mock-images/mate.jpg', { width })).toThrow(RangeError)
    },
  )

  it('el error dice qué ancho llegó', () => {
    expect(() => cloudinaryImageUrl(PHOTO, { width: 0 })).toThrow(
      'El ancho de la foto tiene que ser un entero mayor a 0; se recibió 0.',
    )
  })
})
