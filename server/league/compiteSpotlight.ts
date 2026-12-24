/**
 * Zonas extra para los locales con Compite (plan Local): «Compiten en tu ciudad» en
 * Buscar, las fichas sin reclamar y la ruta de pincho pote. Salen solo los de la misma
 * ciudad, por turnos (todos pasan por delante) y siempre marcados como patrocinados.
 */
import { loadCompanyIdsWithFeaturedPlan } from '../data/restaurantIndex.ts'
import { computeLeague, currentMonthKey, leagueRestaurants } from './monthlyLeague.ts'

export const SPOTLIGHT_MAX = 10
const TURN_MS = 10 * 60_000

export interface SpotlightRestaurant {
  companyId: string
  name: string
  slug: string
  municipality: string
  photoUrl: string
  level: number
  /** Su mejor puesto del mes («3.º en más reservas»), si está en el Top 10. */
  badge: string
}

/** Orden por turnos: el mismo para todos durante unos minutos y distinto en el siguiente. */
export function turnOrder<T extends { companyId: string }>(items: T[], turn: number): T[] {
  if (items.length < 2) return items
  const sorted = [...items].sort((a, b) => a.companyId.localeCompare(b.companyId))
  const start = turn % sorted.length
  return [...sorted.slice(start), ...sorted.slice(0, start)]
}

export async function compiteSpotlight(cityKey: string, now = Date.now()): Promise<SpotlightRestaurant[]> {
  if (!cityKey) return []
  const month = currentMonthKey(new Date(now))
  const [paying, restaurants, boards] = await Promise.all([
    loadCompanyIdsWithFeaturedPlan(),
    leagueRestaurants(month, cityKey),
    computeLeague(month, cityKey),
  ])
  const best = new Map<string, { rank: number; badge: string }>()
  for (const board of boards) {
    for (const entry of board.entries.slice(0, 10)) {
      if (entry.rank < (best.get(entry.companyId)?.rank ?? Infinity)) {
        best.set(entry.companyId, { rank: entry.rank, badge: `${entry.rank}.º en ${board.name.toLowerCase()}` })
      }
    }
  }
  const inPlay = restaurants.filter((item) => paying.has(item.companyId) && item.slug)
  return turnOrder(inPlay, Math.floor(now / TURN_MS)).slice(0, SPOTLIGHT_MAX).map((item) => ({
    companyId: item.companyId,
    name: item.name,
    slug: item.slug,
    municipality: item.municipality,
    photoUrl: item.photoUrl,
    level: item.level,
    badge: best.get(item.companyId)?.badge ?? '',
  }))
}
