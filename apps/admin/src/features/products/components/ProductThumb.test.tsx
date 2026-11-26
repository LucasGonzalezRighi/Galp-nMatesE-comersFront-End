import { render } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import type { Image } from '@galpon/api-client'
import { ProductThumb } from './ProductThumb'

/** Una foto del producto con la dirección que se pase. */
function image(url: string): Image {
  return { publicId: 'galpon/productos/mate', url, width: 3000, height: 4000, alt: 'Mate imperial' }
}

/** La miniatura dibujada (es decorativa: no tiene rol de imagen). */
function thumb(container: HTMLElement): HTMLImageElement | null {
  return container.querySelector('img')
}

describe('ProductThumb', () => {
  it('a Cloudinary le pide una miniatura de 96 px, no el original', () => {
    const { container } = render(
      <ProductThumb
        image={image('https://res.cloudinary.com/nube/image/upload/galpon/productos/mate')}
      />,
    )

    const img = thumb(container)
    expect(img).toHaveAttribute(
      'src',
      'https://res.cloudinary.com/nube/image/upload/f_auto,q_auto:best,c_limit,w_96/galpon/productos/mate',
    )
    expect(img).toHaveAttribute('alt', '')
    expect(img).toHaveAttribute('loading', 'lazy')
    expect(img).toHaveAttribute('width', '40')
  })

  it.each(['/mock-images/mate-imperial-premium.jpg', 'data:image/webp;base64,AAAA'])(
    'deja igual una dirección que no es de Cloudinary: %s',
    (url) => {
      const { container } = render(<ProductThumb image={image(url)} />)

      expect(thumb(container)).toHaveAttribute('src', url)
    },
  )

  it('sin foto dibuja el ícono', () => {
    const { container } = render(<ProductThumb image={null} />)

    expect(thumb(container)).toBeNull()
    expect(container.querySelector('svg')).toBeInTheDocument()
  })
})
