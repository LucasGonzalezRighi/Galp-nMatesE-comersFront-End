import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { ImageTile } from './ImageTile'

describe('ImageTile', () => {
  it('lista: miniatura 4:5, insignia "Principal", "Quitar foto" y el campo del texto alternativo', async () => {
    const user = userEvent.setup()
    const onRemove = vi.fn()
    render(
      <ImageTile
        src="data:image/webp;base64,AAAA"
        alt="Mate imperial"
        status="done"
        isMain
        onRemove={onRemove}
      >
        <label>
          Texto alternativo
          <input defaultValue="Mate imperial" />
        </label>
      </ImageTile>,
    )

    const image = screen.getByRole('img', { name: 'Mate imperial' })
    expect(image).toHaveClass('object-cover')
    expect(image.parentElement).toHaveClass('aspect-[4/5]')
    expect(screen.getByText('Principal')).toBeInTheDocument()
    expect(screen.getByLabelText('Texto alternativo')).toBeInTheDocument()
    expect(screen.queryByRole('progressbar')).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Quitar foto' }))
    expect(onRemove).toHaveBeenCalledTimes(1)
  })

  it('removeLabel distingue el botón de quitar de cada foto de una lista', async () => {
    const user = userEvent.setup()
    const onRemove = vi.fn()
    render(
      <>
        <ImageTile src="data:image/webp;base64,AAAA" alt="" status="done" onRemove={vi.fn()} />
        <ImageTile
          src="data:image/webp;base64,BBBB"
          alt=""
          status="done"
          removeLabel="Quitar la foto 2"
          onRemove={onRemove}
        />
      </>,
    )

    expect(screen.getByRole('button', { name: 'Quitar foto' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Quitar la foto 2' }))
    expect(onRemove).toHaveBeenCalledTimes(1)
  })

  it('rechaza un removeLabel vacío', () => {
    expect(() =>
      render(
        <ImageTile
          src="data:image/webp;base64,AAAA"
          alt=""
          status="done"
          removeLabel="  "
          onRemove={vi.fn()}
        />,
      ),
    ).toThrow(RangeError)
  })

  it('subiendo: barra de progreso con "Subiendo… {p} %" y "Cancelar"', async () => {
    const user = userEvent.setup()
    const onCancel = vi.fn()
    render(
      <ImageTile
        src="blob:http://localhost/mock-1"
        alt=""
        status="uploading"
        progress={40}
        onCancel={onCancel}
        onRemove={vi.fn()}
      />,
    )

    const bar = screen.getByRole('progressbar', { name: 'Subiendo… 40 %' })
    expect(bar).toHaveAttribute('aria-valuenow', '40')
    expect(bar).toHaveAttribute('aria-valuemin', '0')
    expect(bar).toHaveAttribute('aria-valuemax', '100')
    expect(screen.getByText('Subiendo… 40 %')).toBeInTheDocument()
    expect(screen.queryByText('Principal')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Quitar foto' })).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Cancelar' }))
    expect(onCancel).toHaveBeenCalledTimes(1)
  })

  it('error: el mensaje, "Reintentar" y "Quitar"', async () => {
    const user = userEvent.setup()
    const onRetry = vi.fn()
    const onRemove = vi.fn()
    render(
      <ImageTile
        src="blob:http://localhost/mock-2"
        alt=""
        status="error"
        errorMessage="No se pudo subir la foto: revisá la conexión."
        onRetry={onRetry}
        onRemove={onRemove}
      />,
    )

    expect(screen.getByRole('alert')).toHaveTextContent(
      'No se pudo subir la foto: revisá la conexión.',
    )
    await user.click(screen.getByRole('button', { name: 'Reintentar' }))
    await user.click(screen.getByRole('button', { name: 'Quitar' }))
    expect(onRetry).toHaveBeenCalledTimes(1)
    expect(onRemove).toHaveBeenCalledTimes(1)
  })

  it('con aviso: la insignia "Foto chica" y el motivo como texto, que describe a la foto', () => {
    const warning = 'Esta foto es chica (960 × 1280 px): se va a ver borrosa.'
    render(
      <ImageTile
        src="data:image/webp;base64,AAAA"
        alt="Mate imperial"
        status="done"
        warning={warning}
        onRemove={vi.fn()}
      />,
    )

    expect(screen.getByText('Foto chica')).toBeVisible()
    expect(screen.getByText(warning)).toBeVisible()
    // Sin región viva: el aviso nace con texto (NVDA y JAWS no la leerían) y ya describe a la foto.
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
    expect(screen.getByRole('img', { name: 'Mate imperial' })).toHaveAccessibleDescription(warning)
  })

  it('sin aviso no hay insignia ni texto, y la foto no tiene descripción', () => {
    render(
      <ImageTile
        src="data:image/webp;base64,AAAA"
        alt="Mate imperial"
        status="done"
        onRemove={vi.fn()}
      />,
    )

    expect(screen.queryByText('Foto chica')).not.toBeInTheDocument()
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
    expect(screen.getByRole('img', { name: 'Mate imperial' })).not.toHaveAttribute(
      'aria-describedby',
    )
  })

  it.each(['uploading', 'error'] as const)('el aviso no se muestra con la foto en %s', (status) => {
    render(
      <ImageTile
        src="blob:http://localhost/mock-1"
        alt=""
        status={status}
        warning="Esta foto es chica."
        onRemove={vi.fn()}
      />,
    )

    expect(screen.queryByText('Foto chica')).not.toBeInTheDocument()
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
  })

  it('rechaza un aviso vacío', () => {
    expect(() =>
      render(
        <ImageTile
          src="data:image/webp;base64,AAAA"
          alt=""
          status="done"
          warning=" "
          onRemove={vi.fn()}
        />,
      ),
    ).toThrow(RangeError)
  })

  it('a Cloudinary le pide una miniatura de 480 px, no el original', () => {
    render(
      <ImageTile
        src="https://res.cloudinary.com/nube/image/upload/galpon/productos/mate"
        alt="Mate imperial"
        status="done"
        onRemove={vi.fn()}
      />,
    )

    expect(screen.getByRole('img', { name: 'Mate imperial' })).toHaveAttribute(
      'src',
      'https://res.cloudinary.com/nube/image/upload/f_auto,q_auto:best,c_limit,w_480/galpon/productos/mate',
    )
  })

  it.each([
    'data:image/webp;base64,AAAA',
    'blob:http://localhost/mock-1',
    '/mock-images/mate-imperial-premium.jpg',
  ])('deja igual una dirección que no es de Cloudinary: %s', (src) => {
    render(<ImageTile src={src} alt="Mate imperial" status="done" onRemove={vi.fn()} />)

    expect(screen.getByRole('img', { name: 'Mate imperial' })).toHaveAttribute('src', src)
  })

  it('rechaza un progreso fuera de 0 a 100', () => {
    expect(() =>
      render(
        <ImageTile src="blob:x" alt="" status="uploading" progress={120} onRemove={vi.fn()} />,
      ),
    ).toThrow(RangeError)
  })
})
