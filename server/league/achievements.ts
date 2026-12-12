/**
 * Trofeos (logros con ilustración) de cada restaurante, calculados con su
 * actividad real: reservas, reseñas, clientes, QR, visitas, su carta y la liga.
 * Se calculan al vuelo, como las insignias: nunca se desincronizan.
 */
import { adminDb } from '../firebase-admin.ts'
import {
  ACHIEVEMENTS,
  CUISINE_VISITS,
  cuisineMatches,
  type AchievementMetric,
} from '../../src/data/achievements.ts'
import { toMillis, type CompanyHistoryDocs } from './companyBadges.ts'

export interface AchievementStatus {
  id: string
  earned: boolean
  /** Progreso (para los de hitos y cocina). */
  value: number
  target: number
  /** De liga: cuántas veces lo ha ganado. */
  times?: number
  /** De cocina: si su carta ya tiene ese plato. */
  hasDish?: boolean
}

export interface AchievementInputs {
  metrics: Record<AchievementMetric, number>
  dishNames: string[]
  venueTypes: string[]
  /** Puestos 1-3 de su ciudad en las ligas cerradas. */
  podiumRanks: number[]
  /** Escaneos por tipo de QR (para los diseños que se ganan en Compite). */
  scans?: { carta: number; promo: number }
}

/** Suma un contador anidado («qr.total») en todos los documentos de métricas del local. */
function sumField(docs: FirebaseFirestore.DocumentData[], path: string): number {
  return docs.reduce((total, data) => {
    const value = path.split('.').reduce<unknown>((node, key) => (node && typeof node === 'object' ? (node as Record<string, unknown>)[key] : undefined), data)
    return total + (typeof value === 'number' && Number.isFinite(value) ? value : 0)
  }, 0)
}

/** Lee lo que hace falta además del historial: métricas de la app, la carta y el tipo de local. */
export async function loadAchievementInputs(
  companyId: string,
  history: CompanyHistoryDocs,
  podiumRanks: number[],
): Promise<AchievementInputs> {
  const companyRef = adminDb.collection('companies').doc(companyId)
  const [metricsSnap, menuSnap, companySnap, favoritesCount] = await Promise.all([
    companyRef.collection('metrics').limit(600).get().catch(() => null),
    companyRef.collection('menuNodes').where('active', '==', true).limit(500).get().catch(() => null),
    companyRef.get(),
    // Favoritos: personas que lo tienen guardado ahora (como la insignia «Favorito»).
    history.slug
      ? adminDb.collection('users').where('favoriteSlugs', 'array-contains', history.slug).count().get()
        .then((snap) => snap.data().count)
        .catch(() => null)
      : Promise.resolve(null),
  ])
  const metricDocs = metricsSnap?.docs.map((doc) => doc.data()) ?? []

  // Asistencias y clientes, con el mismo criterio que las insignias.
  const now = Date.now()
  const visitsByCustomer = new Map<string, number>()
  let visits = 0
  let groups = 0
  for (const data of history.reservations) {
    const ms = toMillis(data.startTime)
    if (!ms || ms > now || data.noShow === true || data.status !== 'confirmed') continue
    visits += 1
    if (typeof data.pax === 'number' && data.pax >= 6) groups += 1
    const who = String(data.customerUid || data.clientEmail || data.clientPhone || '').toLowerCase()
    if (who) visitsByCustomer.set(who, (visitsByCustomer.get(who) ?? 0) + 1)
  }
  const replied = history.reviews.filter((review) => {
    const reply = review.ownerReply as Record<string, unknown> | undefined
    return Boolean(reply && typeof reply.text === 'string' && reply.text.trim())
  }).length

  const company = companySnap.data() ?? {}
  return {
    metrics: {
      visits,
      reviews: history.reviews.length,
      fiveStars: history.reviews.filter((review) => Number(review.rating) >= 5).length,
      replies: replied,
      customers: visitsByCustomer.size,
      regulars: [...visitsByCustomer.values()].filter((count) => count >= 2).length,
      groups,
      qrScans: sumField(metricDocs, 'qr.total'),
      profileViews: sumField(metricDocs, 'views.profile'),
      favorites: favoritesCount ?? sumField(metricDocs, 'favorites.add'),
      promoClaims: sumField(metricDocs, 'promo.claims'),
    },
    scans: { carta: sumField(metricDocs, 'qr.carta'), promo: sumField(metricDocs, 'qr.promo') },
    dishNames: menuSnap?.docs.map((doc) => String(doc.data().name ?? '')).filter(Boolean) ?? [],
    venueTypes: Array.isArray(company.venueTypes) ? company.venueTypes.map(String) : [],
    podiumRanks,
  }
}

/** Estado de todos los trofeos. El local de ejemplo los tiene todos. */
export function computeAchievements(inputs: AchievementInputs, everything = false): AchievementStatus[] {
  return ACHIEVEMENTS.map((def) => {
    if (def.group === 'league') {
      const rank = Number(def.id.slice(-1))
      const times = inputs.podiumRanks.filter((item) => item === rank).length
      return { id: def.id, earned: everything || times > 0, value: everything ? Math.max(times, 1) : times, target: 1, times }
    }
    if (def.group === 'cuisine') {
      const hasDish = cuisineMatches(def, inputs.dishNames, inputs.venueTypes)
      const value = Math.min(inputs.metrics.visits, CUISINE_VISITS)
      return {
        id: def.id,
        earned: everything || (hasDish && inputs.metrics.visits >= CUISINE_VISITS),
        value: everything ? CUISINE_VISITS : value,
        target: CUISINE_VISITS,
        hasDish: everything || hasDish,
      }
    }
    const target = def.target ?? 1
    const value = inputs.metrics[def.metric ?? 'visits'] ?? 0
    return { id: def.id, earned: everything || value >= target, value: everything ? Math.max(value, target) : value, target }
  })
}

/** Atajo: trofeos de un local (lee lo que falte). */
export async function achievementsForCompany(
  companyId: string,
  options: {
    history?: CompanyHistoryDocs | null
    trophies: Array<{ rank: number; scope: string }>
    everything?: boolean
  },
): Promise<AchievementStatus[]> {
  const { loadCompanyHistory } = await import('./companyBadges.ts')
  const history = options.history ?? await loadCompanyHistory(companyId)
  const podiumRanks = options.trophies.filter((trophy) => trophy.scope === 'city' && trophy.rank >= 1 && trophy.rank <= 3).map((trophy) => trophy.rank)
  const inputs = await loadAchievementInputs(companyId, history, podiumRanks)
  return computeAchievements(inputs, options.everything === true)
}

/** Recuentos que usan los diseños de Compite (de los mismos datos que los trofeos). */
export function achievementCounts(inputs: AchievementInputs): Record<string, number> {
  return {
    ...inputs.metrics,
    menuScans: inputs.scans?.carta ?? 0,
    promoScans: inputs.scans?.promo ?? 0,
  }
}

/** Trofeos y recuentos a la vez (una sola lectura). */
export async function achievementsAndCounts(
  companyId: string,
  options: { history: CompanyHistoryDocs; trophies: Array<{ rank: number; scope: string }>; everything?: boolean },
): Promise<{ achievements: AchievementStatus[]; counts: Record<string, number> }> {
  const podiumRanks = options.trophies.filter((trophy) => trophy.scope === 'city' && trophy.rank >= 1 && trophy.rank <= 3).map((trophy) => trophy.rank)
  const inputs = await loadAchievementInputs(companyId, options.history, podiumRanks)
  return { achievements: computeAchievements(inputs, options.everything === true), counts: achievementCounts(inputs) }
}
