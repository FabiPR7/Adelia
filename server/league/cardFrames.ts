/**
 * Marcos de la tarjeta del restaurante (premios de Compite). El servidor decide
 * cuáles tiene desbloqueados un local; la lista y los textos están también en
 * src/data/cardFrames.ts.
 */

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
] as const

export type CardFrameId = (typeof CARD_FRAME_IDS)[number]

const ID_SET = new Set<string>(CARD_FRAME_IDS)

export function isCardFrameId(value: unknown): value is CardFrameId {
  return typeof value === 'string' && ID_SET.has(value)
}

export interface FrameUnlockInput {
  level: number
  /** Insignias conseguidas (con cualquier metal). */
  badgeIds: Iterable<string>
  /** Ha estado alguna vez en el podio (top 3) de su ciudad. */
  podium: boolean
  /** Es el campeón de este mes (1.º de su ciudad el mes pasado). */
  champion: boolean
}

/** Marcos que puede llevar un local ahora mismo. */
export function unlockedCardFrames(input: FrameUnlockInput): CardFrameId[] {
  const badges = new Set(input.badgeIds)
  const level = input.level
  const unlocked: CardFrameId[] = []
  if (level >= 2) unlocked.push('bronze', 'wood')
  if (level >= 4) unlocked.push('silver')
  if (level >= 5) unlocked.push('crown')
  if (level >= 7) unlocked.push('gold', 'ribbon')
  if (level >= 9) unlocked.push('diamond')
  if (input.champion) unlocked.push('champion')
  if (badges.has('impecable')) unlocked.push('chef')
  if (badges.has('favorito')) unlocked.push('vineyard')
  if (badges.has('iman')) unlocked.push('confetti')
  if (badges.has('respuesta')) unlocked.push('star')
  if (input.podium) unlocked.push('wreath')
  if (badges.has('leyenda')) unlocked.push('laurel_trophy')
  return CARD_FRAME_IDS.filter((id) => unlocked.includes(id))
}

/**
 * Marco elegido que se muestra en público. El de campeón solo vale mientras lo
 * es; los demás se quedan (se ganaron con logros).
 */
export function publicCardFrame(chosen: unknown, champion: boolean): CardFrameId | null {
  if (!isCardFrameId(chosen)) return null
  if (chosen === 'champion' && !champion) return null
  return chosen
}
