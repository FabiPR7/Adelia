/**
 * Marcos de la tarjeta del restaurante (premios de Compite). El servidor decide
 * cuáles tiene desbloqueados un local; la lista y los textos están también en
 * src/data/cardFrames.ts.
 */

export const SEASON_FRAME_IDS = ['halloween', 'christmas', 'new_year', 'valentine', 'summer'] as const
export const CUISINE_FRAME_IDS = [
  'spicy',
  'tacos',
  'sushi',
  'pizza',
  'burger',
  'coffee',
  'tapas',
  'seafood',
  'garden',
  'dessert',
  'cocktails',
  'beer',
] as const

export const CARD_FRAME_IDS = [
  'bronze',
  'silver',
  'gold',
  'diamond',
  'champion',
  'wood',
  'crown',
  'ribbon',
  'chef',
  'vineyard',
  'confetti',
  'star',
  'wreath',
  'laurel_trophy',
  'elegant',
  'place_1',
  'place_2',
  'place_3',
  'grand_trophy',
  ...SEASON_FRAME_IDS,
  ...CUISINE_FRAME_IDS,
] as const

export type CardFrameId = (typeof CARD_FRAME_IDS)[number]
type SeasonFrameId = (typeof SEASON_FRAME_IDS)[number]

const ID_SET = new Set<string>(CARD_FRAME_IDS)

export function isCardFrameId(value: unknown): value is CardFrameId {
  return typeof value === 'string' && ID_SET.has(value)
}

/** Fechas de cada marco de temporada (mes-día, ambos incluidos; hora de Madrid). */
const SEASONS: Record<SeasonFrameId, Array<[string, string]>> = {
  halloween: [['10-15', '11-02']],
  christmas: [['12-01', '12-31'], ['01-01', '01-06']],
  new_year: [['12-26', '12-31'], ['01-01', '01-07']],
  valentine: [['02-01', '02-15']],
  summer: [['06-21', '09-15']],
}

function madridMonthDay(now: Date): string {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid', month: '2-digit', day: '2-digit' })
    .formatToParts(now)
  const month = parts.find((part) => part.type === 'month')?.value ?? '01'
  const day = parts.find((part) => part.type === 'day')?.value ?? '01'
  return `${month}-${day}`
}

export function isSeasonFrame(id: string): id is SeasonFrameId {
  return (SEASON_FRAME_IDS as readonly string[]).includes(id)
}

/** ¿Es temporada de ese marco? */
export function seasonFrameActive(id: SeasonFrameId, now = new Date()): boolean {
  const today = madridMonthDay(now)
  return SEASONS[id].some(([from, to]) => today >= from && today <= to)
}

export interface FrameUnlockInput {
  level: number
  /** Insignias conseguidas (con cualquier metal). */
  badgeIds: Iterable<string>
  /** Ha estado alguna vez en el podio (top 3) de su ciudad. */
  podium: boolean
  /** Puestos del podio conseguidos en su ciudad (1, 2 y/o 3). */
  podiumRanks?: Iterable<number>
  /** Es el campeón de este mes (1.º de su ciudad el mes pasado). */
  champion: boolean
  now?: Date
}

/** Marcos que puede llevar un local ahora mismo. */
export function unlockedCardFrames(input: FrameUnlockInput): CardFrameId[] {
  const badges = new Set(input.badgeIds)
  const ranks = new Set(input.podiumRanks ?? [])
  const level = input.level
  const now = input.now ?? new Date()
  const unlocked = new Set<CardFrameId>()
  if (level >= 2) ['bronze', 'wood'].forEach((id) => unlocked.add(id as CardFrameId))
  if (level >= 3) CUISINE_FRAME_IDS.forEach((id) => unlocked.add(id))
  if (level >= 4) unlocked.add('silver')
  if (level >= 5) unlocked.add('crown')
  if (level >= 6) unlocked.add('elegant')
  if (level >= 7) ['gold', 'ribbon'].forEach((id) => unlocked.add(id as CardFrameId))
  if (level >= 9) unlocked.add('diamond')
  if (input.champion) unlocked.add('champion')
  if (badges.has('impecable')) unlocked.add('chef')
  if (badges.has('favorito')) unlocked.add('vineyard')
  if (badges.has('iman')) unlocked.add('confetti')
  if (badges.has('respuesta')) unlocked.add('star')
  if (badges.has('podio')) unlocked.add('grand_trophy')
  if (badges.has('leyenda')) unlocked.add('laurel_trophy')
  if (input.podium || ranks.size > 0) unlocked.add('wreath')
  if (ranks.has(1)) unlocked.add('place_1')
  if (ranks.has(2)) unlocked.add('place_2')
  if (ranks.has(3)) unlocked.add('place_3')
  // Los de temporada, para todos los locales mientras dura su temporada.
  SEASON_FRAME_IDS.forEach((id) => {
    if (seasonFrameActive(id, now)) unlocked.add(id)
  })
  return CARD_FRAME_IDS.filter((id) => unlocked.has(id))
}

/**
 * Marco elegido que se muestra en público. El de campeón solo mientras lo es y
 * los de temporada solo en sus fechas; los demás se quedan (se ganaron).
 */
export function publicCardFrame(chosen: unknown, champion: boolean, now = new Date()): CardFrameId | null {
  if (!isCardFrameId(chosen)) return null
  if (chosen === 'champion' && !champion) return null
  if (isSeasonFrame(chosen) && !seasonFrameActive(chosen, now)) return null
  return chosen
}
