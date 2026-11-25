/**
 * Marcos de la tarjeta del restaurante (premios de Compite): ids y temporadas.
 * Los retos para ganarlos están en frameChallenges.ts y la colección de cada
 * local en frameCollection.ts. La lista y los textos están también en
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
export type SeasonFrameId = (typeof SEASON_FRAME_IDS)[number]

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

/** ¿Cae esa fecha (en hora de Madrid) dentro de la temporada del marco? */
export function dateInSeason(id: SeasonFrameId, at: Date): boolean {
  const day = madridMonthDay(at)
  return SEASONS[id].some(([from, to]) => day >= from && day <= to)
}

/** ¿Es temporada de ese marco? */
export function seasonFrameActive(id: SeasonFrameId, now = new Date()): boolean {
  const today = madridMonthDay(now)
  return SEASONS[id].some(([from, to]) => today >= from && today <= to)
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
