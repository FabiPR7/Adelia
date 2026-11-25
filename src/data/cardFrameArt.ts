import type { CardFrameId } from './cardFrames'

/**
 * Marcos ilustrados (imágenes en /public/frames). `window` es el hueco del
 * marco en fracciones de la imagen: la foto de la tarjeta se alinea con él y
 * los adornos (copa, uvas, llamas…) quedan por fuera.
 *
 * Generados con IA y limpiados con scripts (fondo transparente y medida del hueco).
 */
export interface CardFrameArt {
  src: string
  window: { left: number; top: number; right: number; bottom: number }
}

export const CARD_FRAME_ART: Partial<Record<CardFrameId, CardFrameArt>> = {
  laurel_trophy: { src: '/frames/laurel_trophy.webp', window: { left: 0.1118, top: 0.2236, right: 0.8862, bottom: 0.9229 } },
  vineyard: { src: '/frames/vineyard.webp', window: { left: 0.1621, top: 0.1504, right: 0.8413, bottom: 0.8682 } },
  wood: { src: '/frames/wood.webp', window: { left: 0.1357, top: 0.1543, right: 0.8618, bottom: 0.8604 } },
  star: { src: '/frames/star.webp', window: { left: 0.168, top: 0.207, right: 0.8306, bottom: 0.8765 } },
  chef: { src: '/frames/chef.webp', window: { left: 0.1631, top: 0.2319, right: 0.8379, bottom: 0.8809 } },
  ribbon: { src: '/frames/ribbon.webp', window: { left: 0.1357, top: 0.127, right: 0.8638, bottom: 0.8628 } },
  wreath: { src: '/frames/wreath.webp', window: { left: 0.2007, top: 0.1675, right: 0.7979, bottom: 0.7627 } },
  confetti: { src: '/frames/confetti.webp', window: { left: 0.168, top: 0.1602, right: 0.8418, bottom: 0.8398 } },
  crown: { src: '/frames/crown.webp', window: { left: 0.1616, top: 0.2012, right: 0.8354, bottom: 0.873 } },
  champion: { src: '/frames/champion.webp', window: { left: 0.2065, top: 0.2188, right: 0.7939, bottom: 0.7915 } },
}

export function cardFrameArt(id: CardFrameId): CardFrameArt | null {
  return CARD_FRAME_ART[id] ?? null
}

/** El marco sobresale de la tarjeta (ilustración o adornos dibujados): hace falta hueco arriba. */
export function frameStandsOut(id: CardFrameId, hasOrnaments: (id: CardFrameId) => boolean): boolean {
  return Boolean(cardFrameArt(id)) || hasOrnaments(id)
}

/**
 * Cuánto sobresale la ilustración de la tarjeta por cada lado, en fracción del
 * ancho de la tarjeta (para dejar hueco y que no tape lo de alrededor).
 */
export function frameArtOverhang(id: CardFrameId): { top: number; bottom: number; side: number } {
  const art = cardFrameArt(id)
  if (!art) return { top: 0, bottom: 0, side: 0 }
  const { left, top, right, bottom } = art.window
  const width = right - left
  const height = bottom - top
  return {
    top: top / height,
    bottom: (1 - bottom) / height,
    side: Math.max(left, 1 - right) / width,
  }
}
