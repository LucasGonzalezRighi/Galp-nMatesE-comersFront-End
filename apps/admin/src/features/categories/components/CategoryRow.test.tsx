import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import type { Category } from '@galpon/api-client'
import type { SortableItemHelpers } from '../../../components/ui/SortableList'
import { CategoryRow } from './CategoryRow'

/** Lo que entrega `SortableList` a cada fila. */
const HELPERS: SortableItemHelpers = {
  index: 0,
  moveUp: vi.fn(),
  moveDown: vi.fn(),
  isFirst: true,
  isLast: true,
  dragHandle: (label) => <button type="button" aria-label={label} />,
}

/** La línea Imperiales con la foto en la dirección que se pase (`null`: sin foto). */
function category(url: string | null): Category {
  return {
    id: 'cat-imperiales',
    slug: 'imperiales',
    name: 'Imperiales',
    group: 'mate',
    blurb: 'Calabaza forrada en cuero.',
    image:
      url === null
        ? null
        : {
            publicId: 'galpon/lineas/imperiales',
            url,
            width: 3000,
            height: 4000,
            alt: 'Mate imperial',
          },
    position: 0,
    productCount: 4,
  }
}

function renderRow(url: string | null) {
  return render(
    <CategoryRow category={category(url)} helpers={HELPERS} onEdit={vi.fn()} onDelete={vi.fn()} />,
  )
}

describe('CategoryRow', () => {
  it('a Cloudinary le pide una miniatura de 96 px, no el original', () => {
    renderRow('https://res.cloudinary.com/nube/image/upload/galpon/lineas/imperiales')

    const img = screen.getByRole('img', { name: 'Mate imperial' })
    expect(img).toHaveAttribute(
      'src',
      'https://res.cloudinary.com/nube/image/upload/f_auto,q_auto:best,c_limit,w_96/galpon/lineas/imperiales',
    )
    expect(img).toHaveAttribute('width', '48')
  })

  it('deja igual una foto que no es de Cloudinary', () => {
    renderRow('/mock-images/mate-imperial-premium.jpg')

    expect(screen.getByRole('img', { name: 'Mate imperial' })).toHaveAttribute(
      'src',
      '/mock-images/mate-imperial-premium.jpg',
    )
  })

  it('sin foto dibuja el ícono', () => {
    renderRow(null)

    expect(screen.queryByRole('img')).not.toBeInTheDocument()
    expect(screen.getByText('Imperiales')).toBeInTheDocument()
  })
})
