/**
 * Marcos de la tarjeta del restaurante: premios de Compite que ven los clientes
 * en Explorar, en el mapa y en la ficha.
 *
 * - De nivel (bronce, plata, oro, diamante) y el de Campeón: se ponen solos.
 * - De colección (madera, chef, viñedo…): cada uno se gana con su reto (o se
 *   regala); el local lo reclama y elige cuál lleva puesto.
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
  /** De temporada: cuándo se gana y se luce. */
  when?: string
  /** Para agrupar en «Premios». */
  group: CardFrameGroup
}

export type CardFrameGroup = 'level' | 'achievement' | 'podium' | 'season' | 'cuisine'

export const CARD_FRAME_GROUPS: Array<{ id: CardFrameGroup; title: string; hint: string }> = [
  { id: 'level', title: 'De nivel', hint: 'Se ganan subiendo de nivel en la Liga.' },
  { id: 'achievement', title: 'De logros', hint: 'Se ganan consiguiendo insignias.' },
  { id: 'podium', title: 'De podio', hint: 'Para los que suben al podio de su ciudad.' },
  { id: 'season', title: 'De temporada', hint: 'Regalo para todos en sus fechas: se reclaman y se lucen cada año en esa temporada.' },
  { id: 'cuisine', title: 'De cocina', hint: 'Cada uno con su propio reto. Gánalos y luce el que mejor va con tu cocina.' },
]

export const CARD_FRAMES: CardFrameDef[] = [
  { id: 'bronze', name: 'Bronce', unlock: 'Desde el nivel 2', kind: 'level', group: 'level' },
  { id: 'silver', name: 'Plata', unlock: 'Desde el nivel 4: con brillo', kind: 'level', group: 'level' },
  { id: 'gold', name: 'Oro', unlock: 'Desde el nivel 7: dorado con destellos', kind: 'level', group: 'level' },
  { id: 'diamond', name: 'Diamante', unlock: 'Niveles 9 y 10: tornasolado', kind: 'level', group: 'level' },
  { id: 'wood', name: 'Madera', unlock: 'Regalo de bienvenida a Compite', kind: 'collection', group: 'level' },
  { id: 'crown', name: 'Corona', unlock: 'Llega al nivel 5', kind: 'collection', group: 'level' },
  { id: 'elegant', name: 'Elegante', unlock: '20 reseñas con media de 4,5★ o más', kind: 'collection', group: 'level' },
  { id: 'ribbon', name: 'Cinta dorada', unlock: 'Llega al nivel 7', kind: 'collection', group: 'level' },
  { id: 'chef', name: 'Chef', unlock: 'Consigue la insignia «Impecable»', kind: 'collection', group: 'achievement' },
  { id: 'vineyard', name: 'Viñedo', unlock: 'Consigue la insignia «Favorito»', kind: 'collection', group: 'achievement' },
  { id: 'confetti', name: 'Fiesta', unlock: 'Consigue la insignia «Imán de clientes»', kind: 'collection', group: 'achievement' },
  { id: 'star', name: 'Estrella', unlock: 'Consigue la insignia «Respuesta rápida»', kind: 'collection', group: 'achievement' },
  { id: 'laurel_trophy', name: 'Copa de laurel', unlock: 'Sé 1.º de tu ciudad alguna vez («Leyenda local»)', kind: 'collection', group: 'achievement' },
  { id: 'champion', name: 'Fuego de campeón', unlock: '1.º de tu ciudad en una liga: todo el mes siguiente', kind: 'level', group: 'podium' },
  { id: 'place_1', name: 'Medalla de oro', unlock: 'Queda 1.º en tu ciudad', kind: 'collection', group: 'podium' },
  { id: 'place_2', name: 'Medalla de plata', unlock: 'Queda 2.º en tu ciudad', kind: 'collection', group: 'podium' },
  { id: 'place_3', name: 'Medalla de bronce', unlock: 'Queda 3.º en tu ciudad', kind: 'collection', group: 'podium' },
  { id: 'wreath', name: 'Corona de laurel', unlock: 'Sube al podio de tu ciudad', kind: 'collection', group: 'podium' },
  { id: 'grand_trophy', name: 'Gran trofeo', unlock: 'Consigue la insignia «Rey del podio»', kind: 'collection', group: 'podium' },
  { id: 'halloween', name: 'Halloween', unlock: 'Regalo de Halloween: se reclama en sus fechas', when: 'Del 15 de octubre al 2 de noviembre', kind: 'collection', group: 'season' },
  { id: 'christmas', name: 'Navidad', unlock: 'Regalo de Navidad: se reclama en sus fechas', when: 'Del 1 de diciembre al 6 de enero', kind: 'collection', group: 'season' },
  { id: 'new_year', name: 'Año Nuevo', unlock: 'Regalo de Año Nuevo: se reclama en sus fechas', when: 'Del 26 de diciembre al 7 de enero', kind: 'collection', group: 'season' },
  { id: 'valentine', name: 'San Valentín', unlock: 'Regalo de San Valentín: se reclama en sus fechas', when: 'Del 1 al 15 de febrero', kind: 'collection', group: 'season' },
  { id: 'summer', name: 'Verano', unlock: 'Regalo de verano: se reclama en sus fechas', when: 'Del 21 de junio al 15 de septiembre', kind: 'collection', group: 'season' },
  { id: 'spicy', name: 'Picante', unlock: '5 reseñas en un solo día', kind: 'collection', group: 'cuisine' },
  { id: 'tacos', name: 'Tacos', unlock: '20 asistencias en una semana', kind: 'collection', group: 'cuisine' },
  { id: 'sushi', name: 'Sushi', unlock: '10 reseñas de 5★', kind: 'collection', group: 'cuisine' },
  { id: 'pizza', name: 'Pizza', unlock: '15 asistencias en un solo día', kind: 'collection', group: 'cuisine' },
  { id: 'burger', name: 'Hamburguesa', unlock: '100 asistencias en total', kind: 'collection', group: 'cuisine' },
  { id: 'coffee', name: 'Café', unlock: '10 reservas antes de las 13:00', kind: 'collection', group: 'cuisine' },
  { id: 'tapas', name: 'Tapas', unlock: 'Responde 20 reseñas', kind: 'collection', group: 'cuisine' },
  { id: 'seafood', name: 'Marisco', unlock: '15 clientes que repiten', kind: 'collection', group: 'cuisine' },
  { id: 'garden', name: 'Huerto', unlock: 'Un mes con 10 asistencias o más y ningún «no vino»', kind: 'collection', group: 'cuisine' },
  { id: 'dessert', name: 'Postres', unlock: '4,8★ de media en tus últimas 15 reseñas', kind: 'collection', group: 'cuisine' },
  { id: 'cocktails', name: 'Cócteles', unlock: '15 mesas de 6 o más', kind: 'collection', group: 'cuisine' },
  { id: 'beer', name: 'Cerveza', unlock: '25 cenas desde las 21:00', kind: 'collection', group: 'cuisine' },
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

/** Rareza de cada marco (como en los juegos): de común a legendaria. */
export type FrameRarity = 'common' | 'rare' | 'epic' | 'legendary'

export const FRAME_RARITY_LABEL: Record<FrameRarity, string> = {
  common: 'Común',
  rare: 'Rara',
  epic: 'Épica',
  legendary: 'Legendaria',
}

export const FRAME_RARITY_ORDER: FrameRarity[] = ['legendary', 'epic', 'rare', 'common']

const LEGENDARY = new Set<string>(['champion', 'diamond', 'place_1', 'grand_trophy', 'laurel_trophy'])
const EPIC = new Set<string>([
  'gold', 'place_2', 'place_3', 'wreath', 'crown', 'elegant', 'ribbon',
  'halloween', 'christmas', 'new_year', 'valentine', 'summer',
])
const COMMON = new Set<string>(['bronze', 'wood'])

export function frameRarity(id: string): FrameRarity {
  if (LEGENDARY.has(id)) return 'legendary'
  if (EPIC.has(id)) return 'epic'
  if (COMMON.has(id)) return 'common'
  return 'rare'
}
