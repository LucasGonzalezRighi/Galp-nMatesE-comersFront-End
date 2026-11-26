/** Origen que sirve las fotos subidas desde el dashboard. */
export const CLOUDINARY_ORIGIN = 'https://res.cloudinary.com'

/**
 * Calidad con que se piden las fotos: la automática más alta de Cloudinary. Las fotos ya llegan
 * comprimidas y la foto es el producto; si el consumo de la cuenta aprieta, se baja acá a
 * `'auto:good'`.
 */
export const CLOUDINARY_QUALITY = 'auto:best'

/** Formato de entrega: `auto` negocia AVIF o WebP con el navegador; `jpg` es fijo. */
export type CloudinaryFormat = 'auto' | 'jpg'

/** Cómo se pide una foto de Cloudinary. */
export interface CloudinaryDelivery {
  /** Ancho máximo en píxeles: un entero mayor a 0. La foto nunca se agranda. */
  width: number
  /** Formato; por omisión `auto`. `jpg` es para quien no negocia el formato (vistas previas al compartir). */
  format?: CloudinaryFormat
}

/** Comienzo de la dirección de una foto subida, hasta `upload/`; después viene el `publicId`. */
const UPLOAD_PREFIX = /^https:\/\/res\.cloudinary\.com\/[^/]+\/image\/upload\/(?=.)/

/** Un tramo de transformaciones (`w_300,c_fill`, `t_nombre`, `$ancho_300`) o una firma (`s--…--`). */
const DELIVERY_SEGMENT = /^(?:s--[\w-]+--|(?:[a-z]{1,3}_|\$)[^,]+(?:,(?:[a-z]{1,3}_|\$)[^,]+)*)$/

/**
 * Indica si una dirección es de una foto subida a Cloudinary (`https://res.cloudinary.com/<nube>/image/upload/…`).
 *
 * @param url - Dirección a revisar.
 * @returns `true` si la sirve Cloudinary; `false` para las locales, `data:`, `blob:` y las de otro servidor.
 */
export function isCloudinaryUrl(url: string): boolean {
  return UPLOAD_PREFIX.test(url)
}

/**
 * Arma la dirección de entrega de una foto de Cloudinary: formato, calidad
 * ({@link CLOUDINARY_QUALITY}) y ancho máximo sin agrandar (`c_limit`). Una dirección que no es de
 * Cloudinary vuelve igual. También vuelve igual la que ya trae transformaciones o firma (el primer
 * tramo después de `upload/`, cuando no es el `publicId` entero): no se transforma dos veces y una
 * firma dejaría de valer.
 *
 * @param url - Dirección de la foto tal como la guarda el back.
 * @param delivery - Ancho y formato pedidos.
 * @returns La dirección con las transformaciones, o `url` sin cambios.
 * @throws RangeError Si el ancho no es un entero mayor a 0.
 * @example
 * cloudinaryImageUrl('https://res.cloudinary.com/nube/image/upload/galpon/productos/mate', { width: 640 })
 * // 'https://res.cloudinary.com/nube/image/upload/f_auto,q_auto:best,c_limit,w_640/galpon/productos/mate'
 */
export function cloudinaryImageUrl(
  url: string,
  { width, format = 'auto' }: CloudinaryDelivery,
): string {
  if (!Number.isInteger(width) || width < 1) {
    throw new RangeError(
      `El ancho de la foto tiene que ser un entero mayor a 0; se recibió ${String(width)}.`,
    )
  }

  const match = UPLOAD_PREFIX.exec(url)
  if (match === null) return url

  const base = match[0]
  const path = url.slice(base.length)
  const firstSlash = path.indexOf('/')
  if (firstSlash !== -1 && DELIVERY_SEGMENT.test(path.slice(0, firstSlash))) return url

  return `${base}f_${format},q_${CLOUDINARY_QUALITY},c_limit,w_${String(width)}/${path}`
}
