// @vitest-environment jsdom

import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { ImageWithPlaceholder } from './ImageWithPlaceholder'

afterEach(() => {
  cleanup()
  // Las precargas (`<link rel="preload">`) quedan en el `head`: cada prueba arranca sin ninguna.
  document.head.replaceChildren()
})

/** Foto subida desde el dashboard, como la devuelve la API. */
const CLOUDINARY_PHOTO =
  'https://res.cloudinary.com/dnhgkx2p9/image/upload/galpon/productos/ffkj4qejvxw06ah8zb6c'

/** Dirección de entrega de esa foto: formato, calidad y un ancho antes del `publicId`. */
const CLOUDINARY_DELIVERY = new RegExp(
  '^https://res[.]cloudinary[.]com/dnhgkx2p9/image/upload/f_auto,q_auto:best,c_limit,w_[0-9]+/galpon/productos/ffkj4qejvxw06ah8zb6c$',
)

/** Comienzo de una foto local pedida al optimizador de Next; sigue el ancho. */
const LOCAL_OPTIMIZED = '/_next/image?url=%2Fmock-images%2Fx.jpg&w='

/** Direcciones de un `srcset`, sin el descriptor de ancho. */
function srcsetUrls(srcset: string | null): string[] {
  return (srcset ?? '')
    .split(', ')
    .map((candidate) => candidate.split(' ')[0] ?? '')
    .filter((url) => url !== '')
}

describe('ImageWithPlaceholder', () => {
  it('con imagen la muestra con su texto alternativo', () => {
    render(<ImageWithPlaceholder src="/mock-images/mate.jpg" alt="Mate imperial" />)

    expect(screen.getByRole('img', { name: 'Mate imperial' })).toHaveAttribute(
      'src',
      expect.stringContaining('mate.jpg'),
    )
  })

  it('trae un sizes por omisión de grilla de productos', () => {
    render(<ImageWithPlaceholder src="/mock-images/mate.jpg" alt="Mate imperial" />)

    expect(screen.getByRole('img', { name: 'Mate imperial' })).toHaveAttribute(
      'sizes',
      '(min-width: 1024px) 25vw, (min-width: 640px) 50vw, 100vw',
    )
  })

  it.each([[null], [undefined], ['']])(
    'sin imagen (%s) muestra una tarjeta de borde punteado con el ícono de imagen',
    (src) => {
      const { container } = render(<ImageWithPlaceholder src={src} alt="Mate imperial" />)

      const placeholder = screen.getByRole('img', { name: 'Mate imperial' })
      expect(placeholder.tagName).toBe('DIV')
      expect(placeholder).toHaveClass('border-dashed')
      expect(container.querySelector('img')).toBeNull()
      expect(placeholder.querySelector('svg')).toHaveAttribute('viewBox', '0 0 256 256')
    },
  )

  it('sin imagen escribe el texto que se le pasa debajo del ícono', () => {
    render(<ImageWithPlaceholder alt="Mate imperial" label="Foto 1 · Mate imperial" />)

    expect(screen.getByText('Foto 1 · Mate imperial')).toBeVisible()
  })

  it('sin imagen ni texto dibuja solo el ícono', () => {
    render(<ImageWithPlaceholder alt="Mate imperial" />)

    expect(screen.getByRole('img', { name: 'Mate imperial' })).toHaveTextContent('')
  })

  it('con imagen no dibuja el texto del marco vacío', () => {
    render(<ImageWithPlaceholder src="/mock-images/mate.jpg" alt="Mate imperial" label="Mate" />)

    expect(screen.queryByText('Mate')).toBeNull()
  })

  it('una foto de Cloudinary se pide a Cloudinary con formato, calidad y ancho, sin pasar por el optimizador de Next', () => {
    render(<ImageWithPlaceholder src={CLOUDINARY_PHOTO} alt="Mate torpedo" />)

    const photo = screen.getByRole('img', { name: 'Mate torpedo' })
    const urls = srcsetUrls(photo.getAttribute('srcset'))
    expect(urls.length).toBeGreaterThan(1)
    for (const url of urls) {
      expect(url).toMatch(CLOUDINARY_DELIVERY)
    }
    expect(new Set(urls).size).toBe(urls.length)
    expect(photo.getAttribute('srcset')).not.toContain('/_next/image')
    expect(photo.getAttribute('src')).toMatch(CLOUDINARY_DELIVERY)
    expect(photo).toHaveAttribute('loading', 'lazy')
  })

  it('una foto local sigue pasando por el optimizador de Next', () => {
    render(<ImageWithPlaceholder src="/mock-images/x.jpg" alt="Mate imperial" />)

    const photo = screen.getByRole('img', { name: 'Mate imperial' })
    const urls = srcsetUrls(photo.getAttribute('srcset'))
    expect(urls.length).toBeGreaterThan(1)
    for (const url of urls) {
      expect(url.startsWith(LOCAL_OPTIMIZED)).toBe(true)
    }
    expect(photo.getAttribute('srcset')).not.toContain('res.cloudinary.com')
  })

  it('con prioridad, una foto de Cloudinary se precarga desde Cloudinary y no es diferida', () => {
    render(<ImageWithPlaceholder src={CLOUDINARY_PHOTO} alt="Mate torpedo" priority />)

    expect(screen.getByRole('img', { name: 'Mate torpedo' })).not.toHaveAttribute('loading', 'lazy')
    const preloads = document.head.querySelectorAll('link[rel="preload"][as="image"]')
    expect(preloads).toHaveLength(1)
    const urls = srcsetUrls(preloads[0]?.getAttribute('imagesrcset') ?? null)
    expect(urls.length).toBeGreaterThan(1)
    for (const url of urls) {
      expect(url).toMatch(CLOUDINARY_DELIVERY)
    }
  })

  it('con prioridad, una foto local se precarga por el optimizador de Next', () => {
    render(<ImageWithPlaceholder src="/mock-images/x.jpg" alt="Mate imperial" priority />)

    expect(screen.getByRole('img', { name: 'Mate imperial' })).not.toHaveAttribute(
      'loading',
      'lazy',
    )
    const preloads = document.head.querySelectorAll('link[rel="preload"][as="image"]')
    expect(preloads).toHaveLength(1)
    expect(preloads[0]?.getAttribute('imagesrcset')).toContain(LOCAL_OPTIMIZED)
  })

  it('sin prioridad no precarga nada', () => {
    render(<ImageWithPlaceholder src={CLOUDINARY_PHOTO} alt="Mate torpedo" />)
    render(<ImageWithPlaceholder src="/mock-images/x.jpg" alt="Mate imperial" />)

    expect(document.head.querySelectorAll('link[rel="preload"]')).toHaveLength(0)
  })

  it('una foto `data:` del modo de prueba se muestra tal cual', () => {
    const dataUrl = 'data:image/png;base64,iVBORw0KGgo='
    render(<ImageWithPlaceholder src={dataUrl} alt="Foto recién subida" />)

    const photo = screen.getByRole('img', { name: 'Foto recién subida' })
    expect(photo).toHaveAttribute('src', dataUrl)
    expect(photo).not.toHaveAttribute('srcset')
  })
})
