import { expandReservations, LEDGER_PARTS, ledgerHalf, ledgerReady, toMillis } from '../stats/companyLedger.ts'
import { Timestamp } from 'firebase-admin/firestore'
import { adminDb } from '../firebase-admin.ts'
import { createCustomerNotification } from '../notifications/service.ts'
import { COLLECTIONS } from '../data/collections.ts'
import {
  companyMissionProgress,
  getMonthKey,
  getWeekKey,
  processCompanyGamification,
  readCompanyGamificationState,
  type CompanyMissionProgressView,
  type CompanyReviewRow,
  type CompanyVisit,
} from './companyProgress.ts'
import { getCompanyLevelForXp, getCompanyXpToNext } from './companyCatalog.ts'
import {
  companyGamificationRef,
  notifyCompanyGamificationChanges,
} from '../notifications/companyNotifications.ts'
import { trustedReservations } from '../trust/visitTrust.ts'

function asDate(value: unknown): Date {
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return value
  }
  if (value instanceof Timestamp) {
    return value.toDate()
  }
  if (value && typeof value === 'object' && 'toDate' in value && typeof (value as { toDate: () => Date }).toDate === 'function') {
    return (value as { toDate: () => Date }).toDate()
  }
  if (typeof value === 'string' || typeof value === 'number') {
    const date = new Date(value)
    if (!Number.isNaN(date.getTime())) {
      return date
    }
  }
  return new Date(0)
}

const COMPANY_LEVEL_COLORS: Record<number, [string, string]> = {
  1: ['#F4E6D4', '#C4A574'],
  2: ['#34D399', '#059669'],
  3: ['#60A5FA', '#2563EB'],
  4: ['#A78BFA', '#6D28D9'],
  5: ['#F97316', '#C2410C'],
  6: ['#FBBF24', '#B45309'],
  7: ['#F43F5E', '#9F1239'],
  8: ['#FB7185', '#7C2D12'],
  9: ['#22D3EE', '#0E7490'],
  10: ['#E879F9', '#BE185D'],
}

/** El progreso guardado vale mientras sea de esta semana y este mes. */
function savedProgress(value: unknown): CompanyMissionProgressView | null {
  if (!value || typeof value !== 'object') return null
  const progress = value as CompanyMissionProgressView
  const now = new Date()
  return progress.weekKey === getWeekKey(now) && progress.monthKey === getMonthKey(now) && Array.isArray(progress.weekly)
    ? progress
    : null
}

export function companyGamificationPayload(
  state: ReturnType<typeof processCompanyGamification>,
  missionProgress: CompanyMissionProgressView | null = null,
) {
  const level = getCompanyLevelForXp(state.xp)
  return {
    state,
    missionProgress,
    level: {
      ...level,
      colors: (level as { colors?: [string, string] }).colors ?? COMPANY_LEVEL_COLORS[level.level] ?? COMPANY_LEVEL_COLORS[1],
      styleClass: (level as { styleClass?: string }).styleClass ?? `companyLevel${level.level}`,
    },
    xpToNext: getCompanyXpToNext(state.xp, level),
  }
}

/** Reservas del local desde `sinceMs`, sacadas de su libro de cuentas (mismo formato que una consulta). */
async function loadRecentLedgerReservations(companyId: string, sinceMs: number): Promise<{ docs: Array<{ id: string; data: () => FirebaseFirestore.DocumentData }> }> {
  const halves = new Set<string>()
  for (let ms = sinceMs; ms <= Date.now() + 86_400_000; ms += 86_400_000) halves.add(ledgerHalf(ms))
  const snaps = await adminDb.getAll(...[...halves].map((half) => adminDb.collection(LEDGER_PARTS).doc(`${companyId}_${half}`)))
  const parts = snaps.flatMap((snap) => {
    const data = snap.data()
    return data ? [{ half: String(data.half ?? ''), res: data.res ?? {}, rev: {}, clm: {} }] : []
  })
  const rows = expandReservations(companyId, parts).filter((row) => toMillis(row.startTime) >= sinceMs)
  return { docs: rows.map(({ __id, ...data }) => ({ id: __id, data: () => data })) }
}

async function loadCompanyContext(companyId: string) {
  const companyRef = adminDb.collection(COLLECTIONS.companies).doc(companyId)
  const since = Timestamp.fromDate(new Date(Date.now() - 62 * 24 * 60 * 60 * 1000))
  const reservationsQuery = adminDb
    .collection(COLLECTIONS.reservations)
    .where('companyId', '==', companyId)
    .where('startTime', '>=', since)
    .limit(400)
  // Con el libro de cuentas listo, las reservas de los últimos 2 meses salen de
  // sus quincenas (unas 6 lecturas) en vez de leer hasta 400 reservas.
  const fromLedger = await ledgerReady()
  const [companySnap, reservationsSnap, reviewsSnap, promotionsSnap, confirmedCountSnap] = await Promise.all([
    companyRef.get(),
    fromLedger
      ? loadRecentLedgerReservations(companyId, since.toMillis())
      : reservationsQuery.get().catch(() =>
        adminDb.collection(COLLECTIONS.reservations).where('companyId', '==', companyId).limit(400).get(),
      ),
    companyRef.collection('reviews').orderBy('createdAt', 'desc').limit(60).get().catch(() =>
      companyRef.collection('reviews').limit(60).get(),
    ),
    companyRef.collection('promotions').where('active', '==', true).limit(40).get(),
    adminDb.collection(COLLECTIONS.reservations)
      .where('companyId', '==', companyId)
      .where('status', '==', 'confirmed')
      .count()
      .get()
      .catch(() => null),
  ])

  if (!companySnap.exists) {
    throw new Error('Restaurante no encontrado.')
  }

  const company = companySnap.data()!
  // Filtro de confianza (server/trust/visitTrust.ts): las asistencias que no
  // cuentan (el dueño, cuentas falsas, topes) no dan XP ni misiones al local.
  const trusted = await trustedReservations(reservationsSnap.docs.map((docSnap) => ({ ...docSnap.data(), __id: docSnap.id })))
  const keptIds = new Set(trusted.kept.map((data) => String(data.__id ?? '')))
  const confirmedInWindow = reservationsSnap.docs.filter((docSnap) => docSnap.data().status === 'confirmed').length
  const keptConfirmed = reservationsSnap.docs.filter((docSnap) => docSnap.data().status === 'confirmed' && keptIds.has(docSnap.id)).length
  const reservations: CompanyVisit[] = reservationsSnap.docs.map((docSnap) => {
    const data = docSnap.data()
    const excluded = data.status === 'confirmed' && !keptIds.has(docSnap.id)
    return {
      id: docSnap.id,
      status: excluded ? 'excluded' : String(data.status ?? ''),
      startTime: asDate(data.startTime),
      pax: typeof data.pax === 'number' ? data.pax : 0,
      clientEmail: String(data.clientEmail ?? ''),
      clientPhone: String(data.clientPhone ?? ''),
      clientName: String(data.clientName ?? ''),
    }
  })
  const reviews: CompanyReviewRow[] = reviewsSnap.docs.map((docSnap) => {
    const data = docSnap.data()
    const reply = data.ownerReply && typeof data.ownerReply === 'object'
      ? data.ownerReply as Record<string, unknown>
      : null
    const replyText = typeof reply?.text === 'string' ? reply.text : ''
    return {
      id: docSnap.id,
      rating: typeof data.rating === 'number' ? data.rating : 0,
      hasPhoto: data.hasPhoto === true,
      createdAt: asDate(data.createdAt),
      replyText,
      replyAt: replyText ? asDate(reply?.updatedAt ?? reply?.createdAt) : null,
    }
  })

  // Respuestas recientes del restaurante: aviso al cliente (antes no se enteraba).
  // La clave lleva la fecha de la respuesta: editarla no vuelve a avisar.
  const replyWindowMs = 15 * 60_000
  await Promise.all(reviewsSnap.docs.map(async (docSnap) => {
    const data = docSnap.data()
    const reply = data.ownerReply && typeof data.ownerReply === 'object'
      ? data.ownerReply as Record<string, unknown>
      : null
    const repliedAt = reply && typeof reply.text === 'string' && reply.text ? asDate(reply.createdAt) : null
    if (!repliedAt || Date.now() - repliedAt.getTime() > replyWindowMs) return
    const customerUid = typeof data.customerUid === 'string' && data.customerUid ? data.customerUid : docSnap.id
    await createCustomerNotification(customerUid, {
      type: 'review_reply',
      title: `${String(company.name ?? 'El restaurante')} ha respondido a tu reseña`,
      body: String(reply?.text ?? '').slice(0, 160),
      icon: '💬',
      actionUrl: company.slug ? `/reservar/${String(company.slug)}` : '/app/reservas',
      actionLabel: 'Ver respuesta',
      dedupeKey: `review_reply:${companyRef.id}:${docSnap.id}:${repliedAt.getTime()}`,
      data: { companyId: companyRef.id, companyName: String(company.name ?? ''), companySlug: String(company.slug ?? '') },
    }).catch(() => undefined)
  }))

  const reviewCount = typeof company.reviewCount === 'number' ? company.reviewCount : reviews.length
  const reviewRatingSum = typeof company.reviewRatingSum === 'number'
    ? company.reviewRatingSum
    : reviews.reduce((sum, review) => sum + review.rating, 0)
  const reviewAdelinas = typeof company.reviewAdelinas === 'number' ? company.reviewAdelinas : 0

  return {
    company,
    companyRef,
    reservations,
    reviews,
    activePromotionCount: promotionsSnap.size,
    // El total histórico se ajusta con la proporción que cuenta en los últimos 2 meses.
    lifetimeConfirmedCount: confirmedCountSnap
      ? Math.round(confirmedCountSnap.data().count * (confirmedInWindow > 0 ? keptConfirmed / confirmedInWindow : 1))
      : reservations.filter((item) => item.status === 'confirmed').length,
    reviewCount,
    reviewRatingSum,
    reviewAdelinas,
    averageRating: reviewCount > 0 ? reviewRatingSum / reviewCount : 0,
  }
}

/**
 * Recalcular lee las reservas, reseñas y promos del local: si se hizo hace poco
 * se devuelve lo guardado. Tras un cambio (`fresh`: reserva confirmada, reseña
 * respondida) el margen es mucho menor para que se vea al momento.
 */
const SYNC_REUSE_MS = 3 * 60_000
const SYNC_REUSE_FRESH_MS = 5_000

export async function syncCompanyGamificationDoc(companyId: string, options: { fresh?: boolean } = {}) {
  const statsRef = companyGamificationRef(companyId)
  const statsSnap = await statsRef.get()
  const firstSync = !statsSnap.exists
  const updatedAt = statsSnap.data()?.updatedAt
  const syncedAt = updatedAt instanceof Timestamp ? updatedAt.toMillis() : 0
  const reuseMs = options.fresh ? SYNC_REUSE_FRESH_MS : SYNC_REUSE_MS
  const cachedProgress = savedProgress(statsSnap.data()?.missionProgress)
  if (!firstSync && cachedProgress && Date.now() - syncedAt < reuseMs) {
    return companyGamificationPayload(
      readCompanyGamificationState(statsSnap.data()?.state as Record<string, unknown> | undefined),
      cachedProgress,
    )
  }

  const loaded = await loadCompanyContext(companyId)
  const before = readCompanyGamificationState(statsSnap.data()?.state as Record<string, unknown> | undefined)
  const context = {
    reservations: loaded.reservations,
    reviews: loaded.reviews,
    activePromotionCount: loaded.activePromotionCount,
    reviewAdelinas: loaded.reviewAdelinas,
    reviewCount: loaded.reviewCount,
    reviewRatingSum: loaded.reviewRatingSum,
    lifetimeConfirmedCount: loaded.lifetimeConfirmedCount,
  }
  const next = processCompanyGamification(statsSnap.data()?.state as Record<string, unknown> | undefined, context)
  const missionProgress = companyMissionProgress(next, context)
  const level = getCompanyLevelForXp(next.xp)

  await statsRef.set({
    companyId,
    xp: next.xp,
    level: level.level,
    levelTitle: level.title,
    name: String(loaded.company.name ?? ''),
    slug: String(loaded.company.slug ?? ''),
    logoUrl: String(loaded.company.logoUrl ?? ''),
    municipality: String(loaded.company.municipality ?? ''),
    country: String(loaded.company.country ?? 'España'),
    reviewAdelinas: loaded.reviewAdelinas,
    reviewCount: loaded.reviewCount,
    averageRating: loaded.averageRating,
    state: next,
    missionProgress,
    updatedAt: Timestamp.now(),
  }, { merge: true })

  await loaded.companyRef.set({
    compiteXp: next.xp,
    compiteLevel: level.level,
  }, { merge: true })

  if (!firstSync) {
    await notifyCompanyGamificationChanges(
      companyId,
      before as unknown as Record<string, unknown>,
      next as unknown as Record<string, unknown>,
    )
  }

  return companyGamificationPayload(next, missionProgress)
}
