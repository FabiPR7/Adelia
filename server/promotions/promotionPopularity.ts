import { adminDb } from '../firebase-admin.ts'

/**
 * Lo «viral» de cada promo: cuánta gente la mira, escanea su QR y la reclama
 * este mes (y la mitad de lo del mes pasado, para que lo de hace semanas pese menos).
 * Sale de los contadores mensuales que ya suma /api/events (companies/{id}/metrics),
 * así que no hay que leer eventos sueltos. Se guarda 30 minutos en memoria.
 */
const POPULARITY_CACHE_MS = 30 * 60_000

/** Cuánto vale cada gesto: reclamar pesa más que mirar. */
export const POPULARITY_WEIGHTS = { views: 1, qrScans: 2, claims: 5 } as const

let cache: { at: number; key: string; promise: Promise<Map<string, number>> } | null = null

function monthKeys(now: Date): { current: string; previous: string } {
  const madrid = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid', year: 'numeric', month: '2-digit' })
    .format(now)
    .slice(0, 7)
  const [year, month] = madrid.split('-').map(Number)
  const prevYear = month === 1 ? year - 1 : year
  const prevMonth = month === 1 ? 12 : month - 1
  return { current: madrid, previous: `${prevYear}-${String(prevMonth).padStart(2, '0')}` }
}

function asCount(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : 0
}

/** Suma los contadores de una promo con sus pesos. */
export function promoPopularityPoints(counters: unknown): number {
  if (!counters || typeof counters !== 'object') return 0
  const row = counters as Record<string, unknown>
  return asCount(row.views) * POPULARITY_WEIGHTS.views
    + asCount(row.qrScans) * POPULARITY_WEIGHTS.qrScans
    + asCount(row.claims) * POPULARITY_WEIGHTS.claims
}

async function readPopularity(companyIds: string[]): Promise<Map<string, number>> {
  const { current, previous } = monthKeys(new Date())
  const totals = new Map<string, number>()
  await Promise.all(companyIds.map(async (companyId) => {
    try {
      const snap = await adminDb.collection('companies').doc(companyId).collection('metrics')
        .where('month', 'in', [current, previous])
        .get()
      for (const doc of snap.docs) {
        const weight = doc.get('month') === current ? 1 : 0.5
        const promos = doc.get('promos')
        if (!promos || typeof promos !== 'object') continue
        for (const [promoId, counters] of Object.entries(promos as Record<string, unknown>)) {
          const points = promoPopularityPoints(counters) * weight
          if (points > 0) totals.set(promoId, (totals.get(promoId) ?? 0) + points)
        }
      }
    } catch (error) {
      // Sin contadores de un local: sus promos cuentan como nuevas (0), no se rompe la lista.
      console.warn('promotionPopularity: no se pudieron leer las métricas de', companyId, error)
    }
  }))
  return totals
}

/** Puntos de popularidad por id de promo, para los locales dados. */
export function loadPromotionPopularity(companyIds: string[]): Promise<Map<string, number>> {
  const key = [...companyIds].sort().join('|')
  if (cache && cache.key === key && Date.now() - cache.at < POPULARITY_CACHE_MS) return cache.promise
  const promise = readPopularity(companyIds)
  cache = { at: Date.now(), key, promise }
  promise.catch(() => {
    cache = null
  })
  return promise
}
