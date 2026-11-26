import { preconnect } from 'react-dom'
import { CLOUDINARY_ORIGIN } from '@galpon/domain'

/**
 * Le pide al navegador que abra ya la conexión con Cloudinary (DNS y TLS), así la primera foto de
 * un producto no la espera. Se llama al dibujar el layout de la tienda; React deja un solo
 * `<link rel="preconnect">` en el `head` aunque se llame varias veces.
 */
export function preconnectPhotoOrigin(): void {
  preconnect(CLOUDINARY_ORIGIN)
}
