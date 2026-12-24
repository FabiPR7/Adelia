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
  /** Cuánto baja el adorno sobre la foto (fracción de su alto): el nombre empieza debajo. */
  inset?: number
}

export const CARD_FRAME_ART: Partial<Record<CardFrameId, CardFrameArt>> = {
  tapas: { src: '/frames/tapas.webp', window: { left: 0.1753, top: 0.1978, right: 0.8174, bottom: 0.8076 } },
  seafood: { src: '/frames/seafood.webp', window: { left: 0.1367, top: 0.1494, right: 0.8672, bottom: 0.8599 }, inset: 0.14 },
  garden: { src: '/frames/garden.webp', window: { left: 0.165, top: 0.2002, right: 0.835, bottom: 0.8599 }, inset: 0.08 },
  dessert: { src: '/frames/dessert.webp', window: { left: 0.1807, top: 0.2314, right: 0.8164, bottom: 0.8486 }, inset: 0.07 },
  cocktails: { src: '/frames/cocktails.webp', window: { left: 0.167, top: 0.2095, right: 0.8315, bottom: 0.896 }, inset: 0.09 },
  beer: { src: '/frames/beer.webp', window: { left: 0.1846, top: 0.2461, right: 0.8145, bottom: 0.8633 }, inset: 0.04 },
  elegant: { src: '/frames/elegant.webp', window: { left: 0.1582, top: 0.2217, right: 0.8408, bottom: 0.8789 } },
  grand_trophy: { src: '/frames/grand_trophy.webp', window: { left: 0.1563, top: 0.2485, right: 0.8423, bottom: 0.8735 }, inset: 0.12 },
  spicy: { src: '/frames/spicy.webp', window: { left: 0.1719, top: 0.2002, right: 0.8262, bottom: 0.8486 }, inset: 0.07 },
  tacos: { src: '/frames/tacos.webp', window: { left: 0.1641, top: 0.2295, right: 0.8384, bottom: 0.8608 }, inset: 0.08 },
  sushi: { src: '/frames/sushi.webp', window: { left: 0.1836, top: 0.2021, right: 0.8262, bottom: 0.8418 }, inset: 0.06 },
  pizza: { src: '/frames/pizza.webp', window: { left: 0.1729, top: 0.2212, right: 0.8281, bottom: 0.8545 }, inset: 0.13 },
  burger: { src: '/frames/burger.webp', window: { left: 0.1602, top: 0.1787, right: 0.8389, bottom: 0.8623 }, inset: 0.10 },
  coffee: { src: '/frames/coffee.webp', window: { left: 0.1626, top: 0.2012, right: 0.8408, bottom: 0.8906 }, inset: 0.08 },
  halloween: { src: '/frames/halloween.webp', window: { left: 0.1616, top: 0.2134, right: 0.8457, bottom: 0.8403 }, inset: 0.04 },
  christmas: { src: '/frames/christmas.webp', window: { left: 0.2056, top: 0.2207, right: 0.7939, bottom: 0.8721 }, inset: 0.11 },
  new_year: { src: '/frames/new_year.webp', window: { left: 0.1685, top: 0.231, right: 0.8306, bottom: 0.8901 }, inset: 0.05 },
  valentine: { src: '/frames/valentine.webp', window: { left: 0.1494, top: 0.1997, right: 0.8447, bottom: 0.832 }, inset: 0.11 },
  summer: { src: '/frames/summer.webp', window: { left: 0.1709, top: 0.1968, right: 0.8032, bottom: 0.8647 } },
  place_1: { src: '/frames/place_1.webp', window: { left: 0.1406, top: 0.1724, right: 0.8584, bottom: 0.894 }, inset: 0.23 },
  place_2: { src: '/frames/place_2.webp', window: { left: 0.1353, top: 0.188, right: 0.8633, bottom: 0.8672 }, inset: 0.29 },
  place_3: { src: '/frames/place_3.webp', window: { left: 0.1582, top: 0.1621, right: 0.8398, bottom: 0.8608 }, inset: 0.25 },
  laurel_trophy: { src: '/frames/laurel_trophy.webp', window: { left: 0.1118, top: 0.2236, right: 0.8862, bottom: 0.9229 }, inset: 0.07 },
  vineyard: { src: '/frames/vineyard.webp', window: { left: 0.1621, top: 0.1504, right: 0.8413, bottom: 0.8682 }, inset: 0.11 },
  wood: { src: '/frames/wood.webp', window: { left: 0.1357, top: 0.1543, right: 0.8618, bottom: 0.8604 }, inset: 0.10 },
  star: { src: '/frames/star.webp', window: { left: 0.168, top: 0.207, right: 0.8306, bottom: 0.8765 }, inset: 0.07 },
  chef: { src: '/frames/chef.webp', window: { left: 0.1631, top: 0.2319, right: 0.8379, bottom: 0.8809 }, inset: 0.11 },
  ribbon: { src: '/frames/ribbon.webp', window: { left: 0.1357, top: 0.127, right: 0.8638, bottom: 0.8628 }, inset: 0.05 },
  wreath: { src: '/frames/wreath.webp', window: { left: 0.2007, top: 0.1675, right: 0.7979, bottom: 0.7627 }, inset: 0.06 },
  confetti: { src: '/frames/confetti.webp', window: { left: 0.168, top: 0.1602, right: 0.8418, bottom: 0.8398 } },
  crown: { src: '/frames/crown.webp', window: { left: 0.1616, top: 0.2012, right: 0.8354, bottom: 0.873 }, inset: 0.04 },
  champion: { src: '/frames/champion.webp', window: { left: 0.2065, top: 0.2188, right: 0.7939, bottom: 0.7915 }, inset: 0.04 },
}

export function cardFrameArt(id: CardFrameId): CardFrameArt | null {
  return CARD_FRAME_ART[id] ?? null
}

/** Hueco que hay que dejar arriba, dentro de la tarjeta, para que el adorno no tape el nombre. */
export function frameTopInset(id: CardFrameId): string {
  return `${Math.round((cardFrameArt(id)?.inset ?? 0) * 100)}%`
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
