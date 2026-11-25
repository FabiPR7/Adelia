/**
 * Vitrina del restaurante: hasta 5 piezas que lo representan (insignias y
 * trofeos del podio de su ciudad), en el orden que elige el local. La usan la
 * web y el servidor.
 *
 * Cada pieza se guarda como una clave:
 *  - «badge:impecable»            → insignia (las antiguas, solo «impecable», también valen)
 *  - «trophy:2026-10:reservations» → trofeo del podio de su ciudad
 */

export const SHOWCASE_MAX = 5

export type ShowcaseTier = 'gold' | 'silver' | 'bronze'

export interface ShowcaseBadgeInput {
  id: string
  name: string
  tier: ShowcaseTier | null
}

export interface ShowcaseTrophyInput {
  month: string
  league: string
  rank: number
  scope?: 'city' | 'spain'
}

export interface ShowcaseItem {
  key: string
  kind: 'badge' | 'trophy'
  /** Dibujo de la medalla: id de la insignia o «trophy». */
  medal: string
  tier: ShowcaseTier
  name: string
  detail: string
}

const TIER_LABEL: Record<ShowcaseTier, string> = { gold: 'Oro', silver: 'Plata', bronze: 'Bronce' }
const TIER_ORDER: ShowcaseTier[] = ['gold', 'silver', 'bronze']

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

/** Pasa las claves antiguas (solo el id de la insignia) a «badge:id». */
export function normalizeShowcaseKey(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  const value = raw.trim()
  if (/^badge:[a-z_]{2,40}$/.test(value)) return value
  if (/^trophy:\d{4}-\d{2}:[a-z_]{2,40}$/.test(value)) return value
  if (/^[a-z_]{2,40}$/.test(value)) return `badge:${value}`
  return null
}

export function trophyKey(trophy: ShowcaseTrophyInput): string {
  return `trophy:${trophy.month}:${trophy.league}`
}

/** Todo lo que el local puede poner en su vitrina: insignias conseguidas y trofeos del podio de su ciudad. */
export function showcaseCandidates(badges: ShowcaseBadgeInput[], trophies: ShowcaseTrophyInput[]): ShowcaseItem[] {
  const trophyItems = trophies
    .filter((trophy) => (trophy.scope ?? 'city') === 'city' && trophy.rank >= 1 && trophy.rank <= 3)
    .sort((a, b) => a.rank - b.rank || b.month.localeCompare(a.month))
    .map((trophy): ShowcaseItem => ({
      key: trophyKey(trophy),
      kind: 'trophy',
      medal: 'trophy',
      tier: rankTier(trophy.rank),
      name: `${trophy.rank}.º ${LEAGUE_LABEL[trophy.league] ?? ''}`.trim(),
      detail: monthLabel(trophy.month),
    }))
  const badgeItems = badges
    .filter((badge): badge is ShowcaseBadgeInput & { tier: ShowcaseTier } => Boolean(badge.tier))
    .sort((a, b) => TIER_ORDER.indexOf(a.tier) - TIER_ORDER.indexOf(b.tier))
    .map((badge): ShowcaseItem => ({
      key: `badge:${badge.id}`,
      kind: 'badge',
      medal: badge.id,
      tier: badge.tier,
      name: badge.name,
      detail: `Insignia de ${TIER_LABEL[badge.tier].toLowerCase()}`,
    }))
  return [...trophyItems, ...badgeItems]
}

/** Las claves válidas (que aún tiene), sin repetir y como mucho 5, en su orden. */
export function cleanShowcaseKeys(raw: unknown, candidates: ShowcaseItem[]): string[] {
  const available = new Set(candidates.map((item) => item.key))
  const keys = (Array.isArray(raw) ? raw : []).map(normalizeShowcaseKey).filter((key): key is string => Boolean(key))
  return [...new Set(keys)].filter((key) => available.has(key)).slice(0, SHOWCASE_MAX)
}

/**
 * Lo que se ve en la vitrina: lo que eligió el local o, si no eligió nada,
 * lo mejor que tiene (trofeos de oro primero).
 */
export function resolveShowcase(raw: unknown, candidates: ShowcaseItem[]): ShowcaseItem[] {
  const chosen = cleanShowcaseKeys(raw, candidates)
  if (chosen.length === 0) {
    // Variado: hasta 3 trofeos (los mejores) y sus insignias; si faltan, más trofeos.
    const trophies = candidates.filter((item) => item.kind === 'trophy')
    const badges = candidates.filter((item) => item.kind === 'badge')
    const picked = [...trophies.slice(0, 3), ...badges].slice(0, SHOWCASE_MAX)
    return [...picked, ...trophies.slice(3)].slice(0, SHOWCASE_MAX)
  }
  const byKey = new Map(candidates.map((item) => [item.key, item]))
  return chosen.map((key) => byKey.get(key)).filter((item): item is ShowcaseItem => Boolean(item))
}
