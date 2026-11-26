/**
 * Vitrina del restaurante: hasta 5 trofeos que lo representan (los de la liga
 * de su ciudad y los logros con ilustración), en el orden que elige el local.
 * La usan la web y el servidor.
 *
 * Cada pieza se guarda como una clave:
 *  - «ach:visits_1000»             → trofeo de logro (src/data/achievements.ts)
 *  - «trophy:2026-10:reservations» → trofeo del podio de su ciudad en un mes
 * Las claves antiguas («badge:…» o solo el id) ya no valen: se ignoran.
 */
import { ACHIEVEMENT_BY_ID, achievementArt, type AchievementRarity } from './achievements'

export const SHOWCASE_MAX = 5

export type ShowcaseTier = 'gold' | 'silver' | 'bronze'

export interface ShowcaseAchievementInput {
  id: string
  earned: boolean
}

export interface ShowcaseTrophyInput {
  month: string
  league: string
  rank: number
  scope?: 'city' | 'spain'
}

export interface ShowcaseItem {
  key: string
  kind: 'achievement' | 'trophy'
  /** Ilustración del trofeo. */
  art: string
  rarity: AchievementRarity
  /** Metal (para el color del texto). */
  tier: ShowcaseTier
  name: string
  detail: string
}

const RARITY_ORDER: AchievementRarity[] = ['legendary', 'epic', 'rare', 'common']
const RARITY_TIER: Record<AchievementRarity, ShowcaseTier> = { legendary: 'gold', epic: 'gold', rare: 'silver', common: 'bronze' }

const LEAGUE_LABEL: Record<string, string> = {
  reservations: 'en reservas',
  promotions: 'en premios',
  rating: 'mejor valorado',
  rising: 'revelación',
}

function monthLabel(month: string): string {
  const [year, mon] = month.split('-').map(Number)
  if (!year || !mon) return ''
  const name = new Date(Date.UTC(year, mon - 1, 15)).toLocaleDateString('es-ES', { month: 'long', timeZone: 'UTC' })
  return `${name} ${year}`
}

const rankTier = (rank: number): ShowcaseTier => (rank === 1 ? 'gold' : rank === 2 ? 'silver' : 'bronze')
const rankRarity = (rank: number): AchievementRarity => (rank === 1 ? 'legendary' : rank === 2 ? 'epic' : 'rare')

/** Clave válida o null (las antiguas de insignias ya no cuentan). */
export function normalizeShowcaseKey(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  const value = raw.trim()
  if (/^ach:[a-z0-9_]{2,40}$/.test(value)) return value
  if (/^trophy:\d{4}-\d{2}:[a-z_]{2,40}$/.test(value)) return value
  return null
}

export function trophyKey(trophy: ShowcaseTrophyInput): string {
  return `trophy:${trophy.month}:${trophy.league}`
}

/** Todo lo que el local puede poner en su vitrina: trofeos de liga de su ciudad y logros conseguidos. */
export function showcaseCandidates(achievements: ShowcaseAchievementInput[], trophies: ShowcaseTrophyInput[]): ShowcaseItem[] {
  const trophyItems = trophies
    .filter((trophy) => (trophy.scope ?? 'city') === 'city' && trophy.rank >= 1 && trophy.rank <= 3)
    .sort((a, b) => a.rank - b.rank || b.month.localeCompare(a.month))
    .map((trophy): ShowcaseItem => ({
      key: trophyKey(trophy),
      kind: 'trophy',
      art: achievementArt(`league_${trophy.rank}`),
      rarity: rankRarity(trophy.rank),
      tier: rankTier(trophy.rank),
      name: `${trophy.rank}.º ${LEAGUE_LABEL[trophy.league] ?? ''}`.trim(),
      detail: monthLabel(trophy.month),
    }))
  const achievementItems = achievements
    .filter((item) => item.earned)
    .map((item) => ACHIEVEMENT_BY_ID.get(item.id))
    .filter((def): def is NonNullable<typeof def> => Boolean(def) && def!.group !== 'league')
    .sort((a, b) => RARITY_ORDER.indexOf(a.rarity) - RARITY_ORDER.indexOf(b.rarity))
    .map((def): ShowcaseItem => ({
      key: `ach:${def.id}`,
      kind: 'achievement',
      art: achievementArt(def.id),
      rarity: def.rarity,
      tier: RARITY_TIER[def.rarity],
      name: def.name,
      // Lo ven los clientes: los de cocina dicen qué es, no cómo se consiguen.
      detail: def.group === 'cuisine' ? 'Especialidad de la casa' : def.unlock,
    }))
  return [...trophyItems, ...achievementItems]
}

/** Las claves válidas (que aún tiene), sin repetir y como mucho 5, en su orden. */
export function cleanShowcaseKeys(raw: unknown, candidates: ShowcaseItem[]): string[] {
  const available = new Set(candidates.map((item) => item.key))
  const keys = (Array.isArray(raw) ? raw : []).map(normalizeShowcaseKey).filter((key): key is string => Boolean(key))
  return [...new Set(keys)].filter((key) => available.has(key)).slice(0, SHOWCASE_MAX)
}

/**
 * Lo que se ve en la vitrina: lo que eligió el local o, si no eligió nada,
 * lo mejor que tiene (hasta 2 trofeos de liga y sus mejores logros).
 */
export function resolveShowcase(raw: unknown, candidates: ShowcaseItem[]): ShowcaseItem[] {
  const chosen = cleanShowcaseKeys(raw, candidates)
  if (chosen.length === 0) {
    // Sin repetir dibujo: un solo trofeo de liga por puesto (oro, plata, bronce).
    const seenArt = new Set<string>()
    const trophies = candidates.filter((item) => {
      if (item.kind !== 'trophy' || seenArt.has(item.art)) return false
      seenArt.add(item.art)
      return true
    })
    const achievements = candidates.filter((item) => item.kind === 'achievement')
    const picked = [...trophies.slice(0, 2), ...achievements].slice(0, SHOWCASE_MAX)
    return [...picked, ...trophies.slice(2)].slice(0, SHOWCASE_MAX)
  }
  const byKey = new Map(candidates.map((item) => [item.key, item]))
  return chosen.map((key) => byKey.get(key)).filter((item): item is ShowcaseItem => Boolean(item))
}
