/**
 * Retos de los marcos de colección: cada marco se gana con algo concreto
 * (asistencias en Navidad, 5 reseñas en un día, subir al podio…). Aquí solo se
 * calcula el progreso con el historial real; guardarlos y reclamarlos va en
 * frameCollection.ts.
 */
import { toMillis, type CompanyHistoryDocs } from './companyBadges.ts'
import { dateInSeason, seasonFrameActive, type CardFrameId, type SeasonFrameId } from './cardFrames.ts'

export interface FrameHistory {
  /** Asistencias: reservas confirmadas, ya pasadas y sin «no vino». */
  visits: Array<{ ms: number; pax: number; who: string }>
  /** Reservas en las que el cliente no vino. */
  noShows: number[]
  reviews: Array<{ ms: number; rating: number; replyMs: number | null }>
}

export interface FrameContext {
  now: Date
  level: number
  badgeIds: ReadonlySet<string>
  /** Puestos del podio conseguidos en su ciudad (1, 2 y/o 3). */
  podiumRanks: ReadonlySet<number>
}

interface Goal {
  label: string
  target: number
  /** Media de estrellas ×10 (45 = 4,5★): así se mide en enteros. */
  stars?: boolean
  measure: (history: FrameHistory, ctx: FrameContext) => number
}

interface FrameChallenge {
  goals: Goal[]
  /** Solo se puede ganar durante su temporada (cuenta lo de esta temporada). */
  season?: SeasonFrameId
  /** No tiene reto: se regala (por ejemplo, el de bienvenida). */
  giftOnly?: boolean
}

export interface FrameGoalProgress {
  label: string
  value: number
  target: number
  /** value y target son estrellas ×10 (45 = 4,5★). */
  stars?: boolean
}

export interface FrameProgress {
  id: CardFrameId
  goals: FrameGoalProgress[]
  done: boolean
  giftOnly: boolean
  season: SeasonFrameId | null
  /** Para los de temporada: si ahora se puede conseguir. */
  available: boolean
}

// ---------- Fechas en hora de Madrid ----------

const MADRID = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Europe/Madrid',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  hourCycle: 'h23',
})

function madridParts(ms: number): { day: string; month: string; hour: number; week: string } {
  const parts = MADRID.formatToParts(new Date(ms))
  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? '00'
  const year = Number(get('year'))
  const month = Number(get('month'))
  const date = Number(get('day'))
  // Lunes de esa semana: identifica la semana (de lunes a domingo).
  const utc = new Date(Date.UTC(year, month - 1, date))
  const monday = new Date(utc.getTime() - ((utc.getUTCDay() + 6) % 7) * 86_400_000)
  return {
    day: `${get('year')}-${get('month')}-${get('day')}`,
    month: `${get('year')}-${get('month')}`,
    hour: Number(get('hour')),
    week: monday.toISOString().slice(0, 10),
  }
}

function maxPerKey<T>(items: T[], key: (item: T) => string): number {
  const counts = new Map<string, number>()
  for (const item of items) counts.set(key(item), (counts.get(key(item)) ?? 0) + 1)
  return Math.max(0, ...counts.values())
}

/** Lo de esta temporada: dentro de sus fechas y de los últimos 100 días (ninguna dura más). */
function inCurrentSeason(season: SeasonFrameId, ms: number, now: Date): boolean {
  return ms <= now.getTime() && now.getTime() - ms <= 100 * 86_400_000 && dateInSeason(season, new Date(ms))
}

// ---------- Medidas ----------

const visitsInSeason = (season: SeasonFrameId) => (h: FrameHistory, ctx: FrameContext) =>
  h.visits.filter((visit) => inCurrentSeason(season, visit.ms, ctx.now)).length

const goodReviewsInSeason = (season: SeasonFrameId) => (h: FrameHistory, ctx: FrameContext) =>
  h.reviews.filter((review) => review.rating >= 4 && inCurrentSeason(season, review.ms, ctx.now)).length

const flag = (value: boolean) => (value ? 1 : 0)

/** Media de las últimas N reseñas (×10 para medir en enteros: 48 = 4,8★). 0 si aún no hay N. */
function recentAverageTimes10(h: FrameHistory, count: number): number {
  if (h.reviews.length < count) return 0
  const recent = [...h.reviews].sort((a, b) => b.ms - a.ms).slice(0, count)
  return Math.floor((recent.reduce((sum, review) => sum + review.rating, 0) / count) * 10)
}

/** Meses cerrados con 10 asistencias o más y ningún «no vino». */
function cleanMonths(h: FrameHistory, ctx: FrameContext): number {
  const current = madridParts(ctx.now.getTime()).month
  const visits = new Map<string, number>()
  for (const visit of h.visits) {
    const month = madridParts(visit.ms).month
    visits.set(month, (visits.get(month) ?? 0) + 1)
  }
  const missed = new Set(h.noShows.map((ms) => madridParts(ms).month))
  return [...visits.entries()].filter(([month, count]) => month < current && count >= 10 && !missed.has(month)).length
}

// ---------- Retos de cada marco ----------

export const FRAME_CHALLENGES: Partial<Record<CardFrameId, FrameChallenge>> = {
  // De nivel y logros
  wood: { goals: [], giftOnly: true },
  crown: { goals: [{ label: 'Nivel', target: 5, measure: (_h, ctx) => Math.min(ctx.level, 5) }] },
  elegant: {
    goals: [
      { label: 'Reseñas', target: 20, measure: (h) => h.reviews.length },
      { label: 'Media de tus últimas 20 reseñas', stars: true, target: 45, measure: (h) => recentAverageTimes10(h, 20) },
    ],
  },
  ribbon: { goals: [{ label: 'Nivel', target: 7, measure: (_h, ctx) => Math.min(ctx.level, 7) }] },
  chef: { goals: [{ label: 'Insignia «Impecable»', target: 1, measure: (_h, ctx) => flag(ctx.badgeIds.has('impecable')) }] },
  vineyard: { goals: [{ label: 'Insignia «Favorito»', target: 1, measure: (_h, ctx) => flag(ctx.badgeIds.has('favorito')) }] },
  confetti: { goals: [{ label: 'Insignia «Imán de clientes»', target: 1, measure: (_h, ctx) => flag(ctx.badgeIds.has('iman')) }] },
  star: { goals: [{ label: 'Insignia «Respuesta rápida»', target: 1, measure: (_h, ctx) => flag(ctx.badgeIds.has('respuesta')) }] },
  laurel_trophy: { goals: [{ label: 'Sé 1.º de tu ciudad en una liga', target: 1, measure: (_h, ctx) => flag(ctx.badgeIds.has('leyenda')) }] },

  // De podio
  place_1: { goals: [{ label: 'Queda 1.º en tu ciudad', target: 1, measure: (_h, ctx) => flag(ctx.podiumRanks.has(1)) }] },
  place_2: { goals: [{ label: 'Queda 2.º en tu ciudad', target: 1, measure: (_h, ctx) => flag(ctx.podiumRanks.has(2)) }] },
  place_3: { goals: [{ label: 'Queda 3.º en tu ciudad', target: 1, measure: (_h, ctx) => flag(ctx.podiumRanks.has(3)) }] },
  wreath: { goals: [{ label: 'Sube al podio de tu ciudad', target: 1, measure: (_h, ctx) => flag(ctx.podiumRanks.size > 0) }] },
  grand_trophy: { goals: [{ label: 'Insignia «Rey del podio»', target: 1, measure: (_h, ctx) => flag(ctx.badgeIds.has('podio')) }] },

  // De temporada: se ganan solo en sus fechas
  halloween: {
    season: 'halloween',
    goals: [{ label: 'Asistencias en Halloween', target: 15, measure: visitsInSeason('halloween') }],
  },
  christmas: {
    season: 'christmas',
    goals: [
      { label: 'Asistencias en Navidad', target: 10, measure: visitsInSeason('christmas') },
      { label: 'Reseñas de 4★ o más en Navidad', target: 3, measure: goodReviewsInSeason('christmas') },
    ],
  },
  new_year: {
    season: 'new_year',
    goals: [{
      label: 'Mesas de 6 o más en Año Nuevo',
      target: 4,
      measure: (h, ctx) => h.visits.filter((visit) => visit.pax >= 6 && inCurrentSeason('new_year', visit.ms, ctx.now)).length,
    }],
  },
  valentine: {
    season: 'valentine',
    goals: [{
      label: 'Mesas para dos en San Valentín',
      target: 8,
      measure: (h, ctx) => h.visits.filter((visit) => visit.pax === 2 && inCurrentSeason('valentine', visit.ms, ctx.now)).length,
    }],
  },
  summer: {
    season: 'summer',
    goals: [
      { label: 'Asistencias en verano', target: 30, measure: visitsInSeason('summer') },
      { label: 'Reseñas de 4★ o más en verano', target: 5, measure: goodReviewsInSeason('summer') },
    ],
  },

  // De cocina: cada uno con su reto
  spicy: {
    goals: [{ label: 'Reseñas en un solo día', target: 5, measure: (h) => maxPerKey(h.reviews, (review) => madridParts(review.ms).day) }],
  },
  tacos: {
    goals: [{ label: 'Asistencias en una semana', target: 20, measure: (h) => maxPerKey(h.visits, (visit) => madridParts(visit.ms).week) }],
  },
  sushi: { goals: [{ label: 'Reseñas de 5★', target: 10, measure: (h) => h.reviews.filter((review) => review.rating >= 5).length }] },
  pizza: {
    goals: [{ label: 'Asistencias en un solo día', target: 15, measure: (h) => maxPerKey(h.visits, (visit) => madridParts(visit.ms).day) }],
  },
  burger: { goals: [{ label: 'Asistencias en total', target: 100, measure: (h) => h.visits.length }] },
  coffee: {
    goals: [{ label: 'Reservas antes de las 13:00', target: 10, measure: (h) => h.visits.filter((visit) => madridParts(visit.ms).hour < 13).length }],
  },
  tapas: { goals: [{ label: 'Reseñas respondidas', target: 20, measure: (h) => h.reviews.filter((review) => review.replyMs !== null).length }] },
  seafood: {
    goals: [{
      label: 'Clientes que repiten',
      target: 15,
      measure: (h) => {
        const counts = new Map<string, number>()
        for (const visit of h.visits) if (visit.who) counts.set(visit.who, (counts.get(visit.who) ?? 0) + 1)
        return [...counts.values()].filter((count) => count >= 2).length
      },
    }],
  },
  garden: { goals: [{ label: 'Un mes con 10+ asistencias y sin «no vino»', target: 1, measure: cleanMonths }] },
  dessert: {
    goals: [
      { label: 'Reseñas', target: 15, measure: (h) => h.reviews.length },
      { label: 'Media de tus últimas 15 reseñas', stars: true, target: 48, measure: (h) => recentAverageTimes10(h, 15) },
    ],
  },
  cocktails: { goals: [{ label: 'Mesas de 6 o más', target: 15, measure: (h) => h.visits.filter((visit) => visit.pax >= 6).length }] },
  beer: { goals: [{ label: 'Cenas desde las 21:00', target: 25, measure: (h) => h.visits.filter((visit) => madridParts(visit.ms).hour >= 21).length }] },
}

/** Pasa las reservas y reseñas de Firestore a lo que usan los retos. */
export function frameHistoryFrom(docs: CompanyHistoryDocs, now = new Date()): FrameHistory {
  const visits: FrameHistory['visits'] = []
  const noShows: number[] = []
  for (const data of docs.reservations) {
    const ms = toMillis(data.startTime)
    if (!ms || ms > now.getTime()) continue
    if (data.noShow === true) {
      noShows.push(ms)
      continue
    }
    if (data.status !== 'confirmed') continue
    visits.push({
      ms,
      pax: typeof data.pax === 'number' ? data.pax : 0,
      who: String(data.customerUid || data.clientEmail || data.clientPhone || '').toLowerCase(),
    })
  }
  const reviews = docs.reviews.map((data) => {
    const reply = data.ownerReply as Record<string, unknown> | undefined
    const replied = reply && typeof reply.text === 'string' && reply.text.trim()
    return {
      ms: toMillis(data.createdAt),
      rating: Number(data.rating) || 0,
      replyMs: replied ? toMillis(reply.createdAt) || null : null,
    }
  })
  return { visits, noShows, reviews }
}

/** Progreso de todos los retos de marcos. */
export function frameChallengeProgress(history: FrameHistory, ctx: FrameContext): FrameProgress[] {
  return (Object.entries(FRAME_CHALLENGES) as Array<[CardFrameId, FrameChallenge]>).map(([id, challenge]) => {
    const available = challenge.season ? seasonFrameActive(challenge.season, ctx.now) : !challenge.giftOnly
    const goals = challenge.goals.map((goal) => ({
      label: goal.label,
      target: goal.target,
      ...(goal.stars ? { stars: true } : {}),
      value: available ? Math.max(0, Math.floor(goal.measure(history, ctx))) : 0,
    }))
    return {
      id,
      goals,
      giftOnly: challenge.giftOnly === true,
      season: challenge.season ?? null,
      available,
      done: available && goals.length > 0 && goals.every((goal) => goal.value >= goal.target),
    }
  })
}
