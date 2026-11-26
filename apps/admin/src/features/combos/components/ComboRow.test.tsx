import { render } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import type { Combo, Image } from '@galpon/api-client'
import type { SortableItemHelpers } from '../../../components/ui/SortableList'
import { ComboRow } from './ComboRow'

/** Lo que entrega `SortableList` a cada fila. */
const HELPERS: SortableItemHelpers = {
  index: 0,
  moveUp: vi.fn(),
  moveDown: vi.fn(),
  isFirst: true,
  isLast: true,
  dragHandle: (label) => <button type="button" aria-label={label} />,
}

/** Una foto con la dirección que se pase. */
function image(url: string): Image {
  return { publicId: 'galpon/productos/pieza', url, width: 3000, height: 4000, alt: 'Pieza' }
}

/** Un combo de un mate, una bombilla y una yerba, con la foto de cada pieza. */
function combo(images: readonly (Image | null)[]): Combo {
  const [mate = null, bombilla = null, yerba = null] = images
  return {
    id: 'cmb-imperial-completo',
    name: 'Imperial completo',
    description: 'El imperial con su bombillón y un kilo de Canarias.',
    items: [
      {
        productId: 'prd-imperial-premium',
        slug: 'mate-imperial-premium',
        name: 'Mate Imperial Premium',
        group: 'mate',
        leathers: ['Negro'],
        unitPriceArs: 39999,
        isPurchasable: true,
        maxQuantity: 5,
        image: mate,
      },
      {
        productId: 'prd-bombillon-premium-curvo',
        slug: 'bombillon-premium-curvo',
        name: 'Bombillón Premium Curvo',
        group: 'bombilla',
        leathers: [],
        unitPriceArs: 28999,
        isPurchasable: true,
        maxQuantity: 5,
        image: bombilla,
      },
      {
        productId: 'prd-yerba-canarias',
        slug: 'yerba-canarias',
        name: 'Yerba Canarias 1 kg',
        group: 'yerba',
        leathers: [],
        unitPriceArs: 9999,
        isPurchasable: true,
        maxQuantity: 30,
        image: yerba,
      },
    ],
    priceArs: 69999,
    netPriceArs: null,
    listPriceArs: 78997,
    savingsArs: 8998,
    isPurchasable: true,
    isSoldOut: false,
    maxQuantity: 5,
    status: 'published',
    position: 0,
  }
}

describe('ComboRow', () => {
  it('pide de 96 px las fotos de Cloudinary de las piezas y deja igual las demás', () => {
    const { container } = render(
      <ComboRow
        combo={combo([
          image('https://res.cloudinary.com/nube/image/upload/galpon/productos/mate'),
          image('/mock-images/bombillon-premium-curvo.jpg'),
          null,
        ])}
        helpers={HELPERS}
        onEdit={vi.fn()}
        onDelete={vi.fn()}
      />,
    )

    const sources = [...container.querySelectorAll('img')].map((img) => img.getAttribute('src'))
    expect(sources).toEqual([
      'https://res.cloudinary.com/nube/image/upload/f_auto,q_auto:best,c_limit,w_96/galpon/productos/mate',
      '/mock-images/bombillon-premium-curvo.jpg',
    ])
    for (const img of container.querySelectorAll('img')) {
      expect(img).toHaveAttribute('alt', '')
      expect(img).toHaveAttribute('width', '40')
    }
  })
})
