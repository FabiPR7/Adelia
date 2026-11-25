/**
 * Marcos de la tarjeta del restaurante: premios de Compite que ven los clientes
 * en Explorar, en el mapa y en la ficha.
 *
 * - De nivel (bronce, plata, oro, diamante) y el de Campeón: se ponen solos.
 * - De colección (madera, chef, viñedo…): se desbloquean con logros y el local
 *   elige cuál lleva puesto.
 *
 * Las condiciones están también en el servidor (server/league/cardFrames.ts),
 * que es quien decide si un local puede llevar un marco.
 */

export type LevelFrameId = 'bronze' | 'silver' | 'gold' | 'diamond' | 'champion'
export type CollectionFrameId =
  | 'wood'
  | 'crown'
  | 'ribbon'
  | 'chef'
  | 'vineyard'
  | 'confetti'
  | 'star'
  | 'wreath'
  | 'laurel_trophy'
export type CardFrameId = 'none' | LevelFrameId | CollectionFrameId

export interface CardFrameDef {
  id: Exclude<CardFrameId, 'none'>
  name: string
  /** Cómo se consigue, en una línea. */
  unlock: string
  kind: 'level' | 'collection'
}

export const CARD_FRAMES: CardFrameDef[] = [
  { id: 'bronze', name: 'Bronce', unlock: 'Desde el nivel 2', kind: 'level' },
  { id: 'silver', name: 'Plata', unlock: 'Desde el nivel 4: con brillo', kind: 'level' },
  { id: 'gold', name: 'Oro', unlock: 'Desde el nivel 7: dorado con destellos', kind: 'level' },
  { id: 'diamond', name: 'Diamante', unlock: 'Niveles 9 y 10: tornasolado', kind: 'level' },
  { id: 'champion', name: 'Fuego de campeón', unlock: '1.º de tu ciudad en una liga: todo el mes siguiente', kind: 'level' },
  { id: 'wood', name: 'Madera', unlock: 'Llega al nivel 2', kind: 'collection' },
  { id: 'crown', name: 'Corona', unlock: 'Llega al nivel 5', kind: 'collection' },
  { id: 'ribbon', name: 'Cinta dorada', unlock: 'Llega al nivel 7', kind: 'collection' },
  { id: 'chef', name: 'Chef', unlock: 'Insignia «Impecable»: reseñas seguidas de 4★ o más', kind: 'collection' },
  { id: 'vineyard', name: 'Viñedo', unlock: 'Insignia «Favorito»: clientes que te guardan', kind: 'collection' },
  { id: 'confetti', name: 'Fiesta', unlock: 'Insignia «Imán de clientes»: clientes nuevos en un mes', kind: 'collection' },
  { id: 'star', name: 'Estrella', unlock: 'Insignia «Respuesta rápida»: respondes reseñas en 48 h', kind: 'collection' },
  { id: 'wreath', name: 'Corona de laurel', unlock: 'Sube al podio de tu ciudad', kind: 'collection' },
  { id: 'laurel_trophy', name: 'Copa de laurel', unlock: 'Sé 1.º de tu ciudad alguna vez («Leyenda local»)', kind: 'collection' },
]

const FRAME_IDS = new Set<string>(CARD_FRAMES.map((frame) => frame.id))

export function isCardFrameId(value: unknown): value is Exclude<CardFrameId, 'none'> {
  return typeof value === 'string' && FRAME_IDS.has(value)
}

/** Marco automático por nivel (sin elegir nada). */
function levelFrame(level: number): CardFrameId {
  if (level >= 9) return 'diamond'
  if (level >= 7) return 'gold'
  if (level >= 4) return 'silver'
  if (level >= 2) return 'bronze'
  return 'none'
}

/**
 * Marco que lleva un local: el que eligió (el servidor ya comprobó que lo tiene);
 * si no eligió, el de campeón cuando lo es y si no, el de su nivel.
 */
export function cardFrameFor(input: {
  prestigeLevel?: number | null
  leagueChampion?: boolean | null
  cardFrame?: string | null
}): CardFrameId {
  if (isCardFrameId(input.cardFrame)) return input.cardFrame
  if (input.leagueChampion) return 'champion'
  return levelFrame(input.prestigeLevel ?? 0)
}

export function cardFrameName(id: CardFrameId): string {
  return CARD_FRAMES.find((frame) => frame.id === id)?.name ?? ''
}

/** Marcos con adornos (copa, uvas, gorro…) que sobresalen de la tarjeta. */
export function frameHasOrnaments(id: CardFrameId): id is CollectionFrameId {
  return CARD_FRAMES.some((frame) => frame.id === id && frame.kind === 'collection')
}
