import { describe, expect, it } from 'vitest'
import { IMAGE_UPLOAD_RULES } from '@galpon/domain'
import { MEDIA_COPY } from './media.copy'

describe('MEDIA_COPY', () => {
  it('la ayuda dice el mínimo, pide la foto original y explica lo de WhatsApp', () => {
    expect(MEDIA_COPY.hint).toBe(
      'JPG, PNG o WebP, hasta 10 MB y al menos 800 px del lado menor. Mejor la original, de 1600 px o más: WhatsApp las achica, salvo que te las manden "como documento".',
    )
  })

  it('la ayuda usa el peso máximo, el lado menor mínimo y el recomendado de las reglas', () => {
    expect(MEDIA_COPY.hint).toContain(`${String(IMAGE_UPLOAD_RULES.maxBytes / 1_048_576)} MB`)
    expect(MEDIA_COPY.hint).toContain(`al menos ${String(IMAGE_UPLOAD_RULES.minShortSide)} px`)
    expect(MEDIA_COPY.hint).toContain(`${String(IMAGE_UPLOAD_RULES.recommendedShortSide)} px`)
  })

  it('el rechazo por medidas sigue en 800 px: la foto chica es un aviso aparte', () => {
    expect(MEDIA_COPY.dimensions(1, 1)).toBe(
      `La foto tiene que medir al menos ${String(IMAGE_UPLOAD_RULES.minShortSide)} px del lado menor (esta mide 1 × 1 px).`,
    )
  })
})
