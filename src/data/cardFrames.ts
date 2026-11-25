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
  | 'elegant'
  | 'place_1'
  | 'place_2'
  | 'place_3'
  | 'grand_trophy'
  | 'halloween'
  | 'christmas'
  | 'new_year'
  | 'valentine'
  | 'summer'
  | 'spicy'
  | 'tacos'
  | 'sushi'
  | 'pizza'
  | 'burger'
  | 'coffee'
  | 'tapas'
  | 'seafood'
  | 'garden'
  | 'dessert'
  | 'cocktails'
  | 'beer'
export type CardFrameId = 'none' | LevelFrameId | CollectionFrameId

export interface CardFrameDef {
  id: Exclude<CardFrameId, 'none'>
  name: string
  /** Cómo se consigue, en una línea. */
  unlock: string
  kind: 'level' | 'collection'
  /** Para agrupar en «Premios». */
  group: CardFrameGroup
}

export type CardFrameGroup = 'level' | 'achievement' | 'podium' | 'season' | 'cuisine'

export const CARD_FRAME_GROUPS: Array<{ id: CardFrameGroup; title: string; hint: string }> = [
  { id: 'level', title: 'De nivel', hint: 'Se ganan subiendo de nivel en la Liga.' },
  { id: 'achievement', title: 'De logros', hint: 'Se desbloquean con insignias y metas.' },
  { id: 'podium', title: 'De podio', hint: 'Para los que suben al podio de su ciudad.' },
  { id: 'season', title: 'De temporada', hint: 'Cualquier local puede llevarlos, solo en sus fechas.' },
  { id: 'cuisine', title: 'De cocina', hint: 'Desde el nivel 3: elige el de tu tipo de cocina.' },
]

export const CARD_FRAMES: CardFrameDef[] = [
  { id: 'bronze', name: 'Bronce', unlock: 'Desde el nivel 2', kind: 'level', group: 'level' },
  { id: 'silver', name: 'Plata', unlock: 'Desde el nivel 4: con brillo', kind: 'level', group: 'level' },
  { id: 'gold', name: 'Oro', unlock: 'Desde el nivel 7: dorado con destellos', kind: 'level', group: 'level' },
  { id: 'diamond', name: 'Diamante', unlock: 'Niveles 9 y 10: tornasolado', kind: 'level', group: 'level' },
  { id: 'wood', name: 'Madera', unlock: 'Llega al nivel 2', kind: 'collection', group: 'level' },
  { id: 'crown', name: 'Corona', unlock: 'Llega al nivel 5', kind: 'collection', group: 'level' },
  { id: 'elegant', name: 'Elegante', unlock: 'Llega al nivel 6', kind: 'collection', group: 'level' },
  { id: 'ribbon', name: 'Cinta dorada', unlock: 'Llega al nivel 7', kind: 'collection', group: 'level' },
  { id: 'chef', name: 'Chef', unlock: 'Insignia «Impecable»: reseñas seguidas de 4★ o más', kind: 'collection', group: 'achievement' },
  { id: 'vineyard', name: 'Viñedo', unlock: 'Insignia «Favorito»: clientes que te guardan', kind: 'collection', group: 'achievement' },
  { id: 'confetti', name: 'Fiesta', unlock: 'Insignia «Imán de clientes»: clientes nuevos en un mes', kind: 'collection', group: 'achievement' },
  { id: 'star', name: 'Estrella', unlock: 'Insignia «Respuesta rápida»: respondes reseñas en 48 h', kind: 'collection', group: 'achievement' },
  { id: 'laurel_trophy', name: 'Copa de laurel', unlock: 'Sé 1.º de tu ciudad alguna vez («Leyenda local»)', kind: 'collection', group: 'achievement' },
  { id: 'champion', name: 'Fuego de campeón', unlock: '1.º de tu ciudad en una liga: todo el mes siguiente', kind: 'level', group: 'podium' },
  { id: 'place_1', name: 'Medalla de oro', unlock: 'Queda 1.º en tu ciudad', kind: 'collection', group: 'podium' },
  { id: 'place_2', name: 'Medalla de plata', unlock: 'Queda 2.º en tu ciudad', kind: 'collection', group: 'podium' },
  { id: 'place_3', name: 'Medalla de bronce', unlock: 'Queda 3.º en tu ciudad', kind: 'collection', group: 'podium' },
  { id: 'wreath', name: 'Corona de laurel', unlock: 'Sube al podio de tu ciudad', kind: 'collection', group: 'podium' },
  { id: 'grand_trophy', name: 'Gran trofeo', unlock: 'Insignia «Rey del podio»: meses seguidos en el top 3', kind: 'collection', group: 'podium' },
  { id: 'halloween', name: 'Halloween', unlock: 'Del 15 de octubre al 2 de noviembre', kind: 'collection', group: 'season' },
  { id: 'christmas', name: 'Navidad', unlock: 'Del 1 de diciembre al 6 de enero', kind: 'collection', group: 'season' },
  { id: 'new_year', name: 'Año Nuevo', unlock: 'Del 26 de diciembre al 7 de enero', kind: 'collection', group: 'season' },
  { id: 'valentine', name: 'San Valentín', unlock: 'Del 1 al 15 de febrero', kind: 'collection', group: 'season' },
  { id: 'summer', name: 'Verano', unlock: 'Del 21 de junio al 15 de septiembre', kind: 'collection', group: 'season' },
  { id: 'spicy', name: 'Picante', unlock: 'Desde el nivel 3', kind: 'collection', group: 'cuisine' },
  { id: 'tacos', name: 'Tacos', unlock: 'Desde el nivel 3', kind: 'collection', group: 'cuisine' },
  { id: 'sushi', name: 'Sushi', unlock: 'Desde el nivel 3', kind: 'collection', group: 'cuisine' },
  { id: 'pizza', name: 'Pizza', unlock: 'Desde el nivel 3', kind: 'collection', group: 'cuisine' },
  { id: 'burger', name: 'Hamburguesa', unlock: 'Desde el nivel 3', kind: 'collection', group: 'cuisine' },
  { id: 'coffee', name: 'Café', unlock: 'Desde el nivel 3', kind: 'collection', group: 'cuisine' },
  { id: 'tapas', name: 'Tapas', unlock: 'Desde el nivel 3', kind: 'collection', group: 'cuisine' },
  { id: 'seafood', name: 'Marisco', unlock: 'Desde el nivel 3', kind: 'collection', group: 'cuisine' },
  { id: 'garden', name: 'Huerto', unlock: 'Desde el nivel 3', kind: 'collection', group: 'cuisine' },
  { id: 'dessert', name: 'Postres', unlock: 'Desde el nivel 3', kind: 'collection', group: 'cuisine' },
  { id: 'cocktails', name: 'Cócteles', unlock: 'Desde el nivel 3', kind: 'collection', group: 'cuisine' },
  { id: 'beer', name: 'Cerveza', unlock: 'Desde el nivel 3', kind: 'collection', group: 'cuisine' },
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
