// @vitest-environment jsdom

import type { ReactNode } from 'react'
import { cleanup, render } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { preconnectPhotoOrigin } from './photo-origin'

afterEach(() => {
  cleanup()
  document.head.replaceChildren()
})

/** Un layout mínimo que abre la conexión al dibujarse, como el de la tienda. */
function Layout(): ReactNode {
  preconnectPhotoOrigin()
  return <main>Tienda</main>
}

describe('preconnectPhotoOrigin', () => {
  it('abre la conexión con Cloudinary antes de que aparezca la primera foto', () => {
    render(<Layout />)

    const links = document.head.querySelectorAll('link[rel="preconnect"]')
    expect(links).toHaveLength(1)
    expect(links[0]).toHaveAttribute('href', 'https://res.cloudinary.com')
    // Las fotos se piden sin CORS: con `crossorigin` la conexión abierta no serviría para ellas.
    expect(links[0]).not.toHaveAttribute('crossorigin')
  })
})
