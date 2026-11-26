'use client'

import type { ImageLoaderProps, ImageProps } from 'next/image'
import type { ReactNode } from 'react'
import Image from 'next/image'
import { cloudinaryImageUrl } from '@galpon/domain'

/** Loader de `next/image`: cada ancho del `srcset` se le pide a Cloudinary. */
function cloudinaryLoader({ src, width }: ImageLoaderProps): string {
  return cloudinaryImageUrl(src, { width })
}

/** Props de {@link CloudinaryImage}: las de `next/image`, sin `loader`. */
export type CloudinaryImageProps = Omit<ImageProps, 'loader'>

/**
 * `next/image` para una foto subida a Cloudinary: la entrega Cloudinary (formato, calidad y ancho
 * en la dirección) y no pasa por `/_next/image`, que solo acepta las fotos locales de
 * `STORE_IMAGES`. Es un componente de cliente porque el `loader` es una función, y una función no
 * viaja de un componente de servidor a `next/image`.
 *
 * @param props - Ver {@link CloudinaryImageProps}.
 */
export function CloudinaryImage(props: CloudinaryImageProps): ReactNode {
  return <Image {...props} loader={cloudinaryLoader} />
}
