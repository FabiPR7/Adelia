import { Router, type Request, type Response } from 'express'
import { ensureBusinessRules, getBusinessRules } from '../config/businessRules.ts'
import { FieldValue, Timestamp } from 'firebase-admin/firestore'
import { randomUUID } from 'node:crypto'
import { isValidClientEmail } from '../email/config.ts'
import { recordMarketingOptOut } from '../email/marketingOptOut.ts'
import { adminAuth, adminDb } from '../firebase-admin.ts'
import {
  assertReservationSlotValid,
  parseBookingDate,
  combineDateAndTime,
  assertReservationStartInFuture,
  isNowBookingTime,
} from '../reservationSlots.ts'
import { defaultSchedule, companyAcceptsReservations, parseCompanyReservationMode } from '../utils.ts'
import {
  createDepositPaymentIntent,
  releaseUnusedDepositPaymentIntent,
  verifyDepositPaymentIntent,
  previewDepositCancellation,
  processReservationDepositOnCancel,
  type DepositCancelOutcome,
} from '../stripe/deposits.ts'
import { notifyReservationCancelled } from '../notifications/reservationEvents.ts'
import { createCompanyNotification } from '../notifications/companyNotifications.ts'
import { evaluateClientCancellation } from '../reservations/cancellation.ts'
import { cancelInvitesForReservation, createReservationInvites } from '../reservations/invites.ts'
import {
  createReservationWithOccupiedSlot,
  depositClaimRef,
  isAlreadyExistsError,
  SlotUnavailableError,
} from '../reservations/bookReservation.ts'
import { readCompanyOps } from '../data/companyOps.ts'
import { madridDayRange } from '../utils/madridDateTime.ts'
import { bookingLimitMessage, reachedBookingLimit } from '../reservations/bookingLimit.ts'
import { computeDaySlots, promoDayBlockMessage, promoSlotReason, isPromoTimeConstrained, type SlotPromotion } from '../reservations/slotAvailability.ts'
import { buildBookingRules, depositAmountCents, depositRuleFromCompany } from '../reservations/bookingRules.ts'
import { clampEnabledMaps, parseStoredPlanId, planAllowsDeposits, planMaxTables } from '../company/planLimits.ts'
import { readGamificationFromDocs, userGamificationRef, writeGamification } from '../data/userGamification.ts'
import { consumeInventoryItem, numberRecord } from '../gamification/inventory.ts'
import { DEPOSIT_PASS_ITEM_ID, EXTRA_PAX_ITEM_ID } from '../gamification/inventoryItems.ts'
import { isPromoLockedForBooking,
  previewCancellationPenalty,
  previewCancelShieldCount,
  PROMO_LOCK_BOOKING_MESSAGE,
} from '../gamification/cancellationPenalty.ts'
import { InputError, asDateYmd, asId, asInt, asOptionalTrimmed, asPlainText, asSlug } from '../security/validate.ts'
import { allowPublicCache } from '../security/httpCache.ts'
import { cleanDisplayName, displayNameError } from '../data/usernames.ts'
import { getSecurityConfig } from '../security/securityConfig.ts'
import { requireRecaptcha } from '../security/recaptcha.ts'
import {
  countCustomerPromotionReservations,
  customerLimitMessage,
  isPromotionSoldOut,
  readMaxClaimsPerCustomer,
} from '../promotions/customerPromotionUses.ts'
import { ensurePaymentMethodDomains } from '../stripe/paymentDomains.ts'
import { isStripeAccountUnavailable } from '../stripe/connect.ts'
import { companyMainPhoto } from '../utils/companyMainPhoto.ts'
import { groupMenuNoteLine, sanitizeGroupMenus } from '../../src/utils/groupMenus.ts'
import { activeTodayOffer } from '../../src/utils/todayOffer.ts'

const router = Router()

async function resolveBookingCustomer(req: Request): Promise<{
  uid: string
  displayName: string
  email: string
  phone: string
  photoUrl: string
} | null> {
  const header = req.headers.authorization
  if (!header?.startsWith('Bearer ')) {
    return null
  }

  try {
    const decoded = await adminAuth.verifyIdToken(header.slice(7))
    const userSnap = await adminDb.collection('users').doc(decoded.uid).get()
    const data = userSnap.data()
    if (!userSnap.exists || data?.role !== 'customer') {
      return null
    }

    const emailFromDoc = typeof data.email === 'string' ? data.email.trim().toLowerCase() : ''
    const emailFromToken = typeof decoded.email === 'string' ? decoded.email.trim().toLowerCase() : ''

    return {
      uid: decoded.uid,
      displayName: typeof data.displayName === 'string' && data.displayName.trim()
        ? data.displayName.trim()
        : 'Cliente',
      email: emailFromDoc || emailFromToken,
      phone: typeof data.phone === 'string' ? data.phone.trim() : '',
      photoUrl: typeof data.photoUrl === 'string' ? data.photoUrl : '',
    }
  } catch {
    return null
  }
}

async function findReservationByCancelToken(token: string) {
  const snapshot = await adminDb
    .collection('reservations')
    .where('cancelToken', '==', token)
    .limit(1)
    .get()

  if (snapshot.empty) {
    return null
  }

  const doc = snapshot.docs[0]
  return {
    ref: doc.ref,
    id: doc.id,
    data: doc.data(),
  }
}

function buildPublicCancelSuccessMessage(
  depositOutcome: DepositCancelOutcome,
  depositAmountCents: number | null,
): string {
  if (depositOutcome === 'captured' && depositAmountCents) {
    const amountLabel = (depositAmountCents / 100).toFixed(2).replace('.', ',')
    return `Tu reserva ha sido cancelada correctamente. Se ha cobrado la fianza de ${amountLabel} € en tu tarjeta.`
  }

  if (depositOutcome === 'released' && depositAmountCents) {
    const amountLabel = (depositAmountCents / 100).toFixed(2).replace('.', ',')
    return `Tu reserva ha sido cancelada correctamente. La fianza de ${amountLabel} € no se ha cobrado.`
  }

  return 'Tu reserva ha sido cancelada correctamente.'
}

function stringList(value: unknown, max: number) {
  if (!Array.isArray(value)) {
    return [] as string[]
  }
  return value.filter((item): item is string => typeof item === 'string' && item.trim().length > 0).slice(0, max)
}

/**
 * Mesas reservables, en el orden del local. Si tiene más de las que permite su
 * plan (por ejemplo, tras bajar de plan), solo se ofrecen las primeras; el resto
 * se conserva por si vuelve a subir.
 */
export async function loadBookableTables(companyId: string, planIdRaw: unknown) {
  const snapshot = await adminDb
    .collection('tables')
    .where('companyId', '==', companyId)
    .limit(80)
    .get()
  const tables = snapshot.docs
    .map((item) => ({
      id: item.id,
      name: item.data().name as string,
      capacity: (item.data().capacity as number) ?? 2,
      sortOrder: (item.data().sortOrder as number) ?? 0,
      floorPlanId: typeof item.data().floorPlanId === 'string' ? item.data().floorPlanId : '',
    }))
    .sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name, 'es'))
  const max = planMaxTables(parseStoredPlanId(planIdRaw))
  return max == null ? tables : tables.slice(0, max)
}

export function publicWebsite(value: unknown): string {
  if (typeof value !== 'string' || !value.trim()) return ''
  const raw = value.trim()
  try {
    const url = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`)
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.toString() : ''
  } catch {
    return ''
  }
}

function mapPublicCompany(id: string, data: FirebaseFirestore.DocumentData) {
  const photos = stringList(data.photos, 10)
  const characteristics = stringList(data.characteristics, 20)
  const venueTypes = stringList(data.venueTypes, 3)
  const amenities = stringList(data.amenities, 40)
  const planId = parseStoredPlanId(data.planId)
  const rawFloorPlan = data.floorPlan ?? { enabled: false }
  const rawFloorPlans = Array.isArray(data.floorPlans) && data.floorPlans.length > 0
    ? data.floorPlans
    : [rawFloorPlan]
  const floorPlans = clampEnabledMaps(rawFloorPlans as Array<{ enabled?: unknown }>, planId)
  const floorPlan = clampEnabledMaps([rawFloorPlan as { enabled?: unknown }], planId)[0]
  const depositMinPax = typeof data.depositMinPax === 'number' && data.depositMinPax > 0
    ? Math.trunc(data.depositMinPax)
    : null
  const depositPerGuestCents = typeof data.depositPerGuestCents === 'number' && data.depositPerGuestCents > 0
    ? Math.trunc(data.depositPerGuestCents)
    : null
  const depositsAllowed = planAllowsDeposits(planId)

  return {
    id,
    name: data.name as string,
    slug: data.slug as string,
    planId,
    phone: (data.phone as string) ?? '',
    contactEmail: '',
    // La web propia del local (solo http/https), que el panel promete enlazar en la ficha.
    website: publicWebsite(data.website),
    location: (data.location as string) ?? '',
    municipality: (data.municipality as string) ?? '',
    country: (data.country as string) ?? '',
    postalCode: (data.postalCode as string) ?? '',
    description: (data.description as string) ?? '',
    logoUrl: (data.logoUrl as string) ?? '',
    photos,
    mainPhotoIndex: typeof data.mainPhotoIndex === 'number'
      ? Math.max(0, Math.min(9, Math.trunc(data.mainPhotoIndex)))
      : 0,
    videos: stringList(data.videos, 2),
    characteristics,
    venueTypes,
    amenities,
    priceRange: typeof data.priceRange === 'string' ? data.priceRange : '',
    latitude: typeof data.latitude === 'number' ? data.latitude : null,
    longitude: typeof data.longitude === 'number' ? data.longitude : null,
    timeSlotMinutes: (data.timeSlotMinutes as number) ?? 120,
    reservationMode: parseCompanyReservationMode(data.reservationMode),
    // Sin reclamar: sin horario inventado (solo el que venga de sus datos públicos).
    schedule: data.schedule ?? (data.unclaimed === true ? null : defaultSchedule()),
    /** Ficha creada por Lunelia con datos públicos; el local aún no la gestiona. */
    unclaimed: data.unclaimed === true,
    /** Local de ejemplo para enseñar a los dueños cómo puede verse su ficha. */
    showcase: data.showcase === true,
    floorPlan,
    floorPlans,
    reviewCount: typeof data.reviewCount === 'number' ? data.reviewCount : 0,
    reviewRatingSum: typeof data.reviewRatingSum === 'number' ? data.reviewRatingSum : 0,
    reviewAdelinas: typeof data.reviewAdelinas === 'number' ? data.reviewAdelinas : 0,
    depositMinPax: depositsAllowed ? depositMinPax : null,
    depositPerGuestCents: depositsAllowed ? depositPerGuestCents : null,
    depositEnabled: depositsAllowed && (data.depositEnabled === true || (data.depositEnabled !== false && depositMinPax != null)),
    depositCancellationHours: typeof data.depositCancellationHours === 'number'
      && data.depositCancellationHours > 0
      ? Math.trunc(data.depositCancellationHours)
      : null,
    groupMenus: sanitizeGroupMenus(data.groupMenus),
    todayOffer: data.unclaimed === true ? null : activeTodayOffer(data.todayOffer),
    stripeAccountId: null as string | null,
    stripeChargesEnabled: data.stripeChargesEnabled === true,
    stripeDetailsSubmitted: data.stripeDetailsSubmitted === true,
  }
}

async function getCompanyBySlug(slug: string) {
  let normalized: string
  try {
    normalized = asSlug(slug)
  } catch {
    return null
  }
  const snapshot = await adminDb
    .collection('companies')
    .where('slug', '==', normalized)
    .limit(1)
    .get()

  if (snapshot.empty) {
    return null
  }

  const docSnap = snapshot.docs[0]
  if (docSnap.data()?.deactivated === true) {
    // El dueño ha desactivado la ficha: para el público no existe.
    return null
  }
  const data = (await readCompanyOps(docSnap.id)) ?? docSnap.data()
  return mapPublicCompany(docSnap.id, data)
}

async function getCompanyRecordBySlug(slug: string) {
  let normalized: string
  try {
    normalized = asSlug(slug)
  } catch {
    return null
  }
  const snapshot = await adminDb
    .collection('companies')
    .where('slug', '==', normalized)
    .limit(1)
    .get()

  if (snapshot.empty) {
    return null
  }

  const docSnap = snapshot.docs[0]
  if (docSnap.data()?.deactivated === true) {
    return null
  }
  const data = (await readCompanyOps(docSnap.id)) ?? docSnap.data()
  return {
    id: docSnap.id,
    data,
    public: mapPublicCompany(docSnap.id, data),
  }
}

function mapReviewMediaItems(value: unknown) {
  if (!Array.isArray(value)) {
    return []
  }

  return value.flatMap((item) => {
    if (!item || typeof item !== 'object') {
      return []
    }

    const record = item as Record<string, unknown>
    const url = typeof record.url === 'string' ? record.url.trim() : ''
    const type = record.type === 'video' ? 'video' : record.type === 'image' ? 'image' : null

    if (!url || !type) {
      return []
    }

    return [{ url, type }]
  })
}

function mapReviewTaggedProducts(value: unknown) {
  if (!Array.isArray(value)) {
    return []
  }

  return value.flatMap((item) => {
    if (!item || typeof item !== 'object') {
      return []
    }

    const record = item as Record<string, unknown>
    const nodeId = typeof record.nodeId === 'string' ? record.nodeId : ''
    const boardId = typeof record.boardId === 'string' ? record.boardId : ''
    const name = typeof record.name === 'string' ? record.name.trim() : ''

    if (!nodeId || !boardId || !name) {
      return []
    }

    return [{ nodeId, boardId, name }]
  })
}

function mapReviewTaggedPromotions(value: unknown) {
  if (!Array.isArray(value)) {
    return []
  }

  return value.flatMap((item) => {
    if (!item || typeof item !== 'object') {
      return []
    }

    const record = item as Record<string, unknown>
    const promotionId = typeof record.promotionId === 'string' ? record.promotionId : ''
    const name = typeof record.name === 'string' ? record.name.trim() : ''

    if (!promotionId || !name) {
      return []
    }

    return [{ promotionId, name }]
  })
}

function mapOwnerReply(value: unknown) {
  if (!value || typeof value !== 'object') {
    return null
  }

  const record = value as Record<string, unknown>
  const text = typeof record.text === 'string' ? record.text.trim() : ''
  const createdAt = (record.createdAt as Timestamp | undefined)?.toDate?.()
  const updatedAt = (record.updatedAt as Timestamp | undefined)?.toDate?.()

  if (!text || !createdAt) {
    return null
  }

  return {
    text,
    createdAt: createdAt.toISOString(),
    updatedAt: updatedAt?.toISOString(),
  }
}

export function mapPublicReview(id: string, data: FirebaseFirestore.DocumentData) {
  const rating = typeof data.rating === 'number' ? data.rating : null
  const comment = typeof data.comment === 'string' ? data.comment : ''
  const createdAt = (data.createdAt as Timestamp | undefined)?.toDate?.()
  const mediaItems = mapReviewMediaItems(data.mediaItems)
  const legacyHasPhoto = data.hasPhoto === true
  const hasPhoto = legacyHasPhoto || mediaItems.some((item) => item.type === 'image')

  if (rating == null || !createdAt) {
    return null
  }

  return {
    id,
    customerName: typeof data.customerName === 'string' ? data.customerName : '',
    rating,
    comment,
    hasPhoto,
    mediaItems,
    taggedProducts: mapReviewTaggedProducts(data.taggedProducts),
    taggedPromotions: mapReviewTaggedPromotions(data.taggedPromotions),
    createdAt: createdAt.toISOString(),
    ownerReply: mapOwnerReply(data.ownerReply),
    helpfulCount: typeof data.helpfulCount === 'number' ? data.helpfulCount : 0,
  }
}

/**
 * Stripe solo retiene una fianza unos 7 días: si la reserva es más tarde, la
 * retención caduca antes y no se podría cobrar si el cliente no viene.
 */
/** Con fianza, días máximos de antelación (en la base de datos). */
function depositMaxDaysAhead(): number {
  return getBusinessRules().depositMaxDaysAhead
}
function depositTooFarMessage(): string {
  return `Este restaurante pide fianza: solo se puede reservar con hasta ${depositMaxDaysAhead()} días de antelación.`
}

function depositStartTooFar(startTime: Date): boolean {
  return startTime.getTime() - Date.now() > depositMaxDaysAhead() * 24 * 60 * 60 * 1000
}

router.post('/:slug/deposit-intent', async (req: Request<Record<string, string>>, res: Response) => {
  try {
    const record = await getCompanyRecordBySlug(req.params.slug)

    if (!record) {
      res.status(404).json({ error: 'Restaurante no encontrado.' })
      return
    }

    if (!companyAcceptsReservations(record.data.reservationMode)) {
      res.status(409).json({ error: 'Este restaurante no admite reservas.' })
      return
    }

    if (!planAllowsDeposits(parseStoredPlanId(record.data.planId))) {
      res.status(409).json({ error: 'Este plan no admite fianzas.' })
      return
    }

    const pax = asInt(req.body?.pax, 1, 50, 'El número de comensales')

    const stripeAccountId = typeof record.data.stripeAccountId === 'string'
      ? record.data.stripeAccountId
      : null
    const stripeChargesEnabled = record.data.stripeChargesEnabled === true

    const depositRule = depositRuleFromCompany(record.data)
    const amountCents = depositAmountCents(depositRule, pax)

    if (amountCents <= 0) {
      res.json({ required: false, amountCents: 0 })
      return
    }

    if (!stripeAccountId || !stripeChargesEnabled) {
      res.status(409).json({
        error: 'Este restaurante aún no puede cobrar fianzas. Contacta con el local.',
      })
      return
    }

    // La web manda la fecha: así no se retiene la tarjeta para una reserva que luego se rechazaría.
    const intentDate = typeof req.body?.date === 'string' ? req.body.date.trim() : ''
    const intentTime = typeof req.body?.time === 'string' ? req.body.time.trim() : ''
    if (/^\d{4}-\d{2}-\d{2}$/.test(intentDate) && /^\d{2}:\d{2}$/.test(intentTime)
      && depositStartTooFar(combineDateAndTime(parseBookingDate(intentDate), intentTime))) {
      res.status(409).json({ error: depositTooFarMessage() })
      return
    }

    // Apple Pay / Google Pay en la web: el dominio tiene que estar dado de alta en la
    // cuenta de Stripe del local. Se hace una vez y no frena la reserva si falla.
    void ensurePaymentMethodDomains(stripeAccountId)
      .catch((error) => console.warn('payment domains:', error instanceof Error ? error.message : error))

    const payment = await createDepositPaymentIntent({
      connectedAccountId: stripeAccountId,
      amountCents,
      companyId: record.id,
      slug: req.params.slug,
      pax,
    })

    res.json({
      required: true,
      amountCents,
      depositMinPax: depositRule?.fromPax ?? null,
      depositPerGuestCents: depositRule?.perGuestCents ?? null,
      stripeAccountId,
      clientSecret: payment.clientSecret,
      paymentIntentId: payment.paymentIntentId,
    })
  } catch (error) {
    if (error instanceof InputError) {
      res.status(400).json({ error: error.message })
      return
    }
    if (isStripeAccountUnavailable(error)) {
      // La cuenta guardada no existe con la clave actual (p. ej. se creó en modo prueba).
      res.status(409).json({ error: 'Este restaurante aún no puede cobrar fianzas. Contacta con el local.' })
      return
    }
    console.error('Public deposit intent error:', error)
    res.status(500).json({ error: 'No se pudo preparar la fianza.' })
  }
})

router.get('/:slug/reviews', async (req: Request<Record<string, string>>, res: Response) => {
  try {
    let slug: string
    try {
      slug = asSlug(req.params.slug)
    } catch {
      res.status(404).json({ error: 'Restaurante no encontrado.' })
      return
    }
    const companySnap = await adminDb
      .collection('companies')
      .where('slug', '==', slug)
      .limit(1)
      .get()

    if (companySnap.empty || companySnap.docs[0].data()?.deactivated === true) {
      res.status(404).json({ error: 'Restaurante no encontrado.' })
      return
    }

    const companyDoc = companySnap.docs[0]
    const companyData = companyDoc.data()
    const reviewCount = typeof companyData.reviewCount === 'number' ? companyData.reviewCount : 0
    const reviewRatingSum = typeof companyData.reviewRatingSum === 'number'
      ? companyData.reviewRatingSum
      : 0

    // Por páginas (?limit=10&before=<fecha ISO>&rating=1..5): la ficha pide 10 y
    // «Ver más» trae las siguientes. Sin ?limit sigue el modo antiguo (80 de golpe)
    // para las versiones de la app que aún no lo usan.
    const pageLimit = Number(req.query.limit)
    if (Number.isFinite(pageLimit) && pageLimit > 0) {
      const size = Math.min(20, Math.max(1, Math.trunc(pageLimit)))
      const rating = Number(req.query.rating)
      const before = typeof req.query.before === 'string' ? new Date(req.query.before) : null
      let pageQuery: FirebaseFirestore.Query = adminDb.collection('companies').doc(companyDoc.id).collection('reviews')
      if (Number.isInteger(rating) && rating >= 1 && rating <= 5) pageQuery = pageQuery.where('rating', '==', rating)
      pageQuery = pageQuery.orderBy('createdAt', 'desc')
      if (before && !Number.isNaN(before.getTime())) pageQuery = pageQuery.startAfter(Timestamp.fromDate(before))
      const pageSnap = await pageQuery.limit(size + 1).get()
      const pageReviews = pageSnap.docs
        .slice(0, size)
        .map((item) => mapPublicReview(item.id, item.data()))
        .filter((review): review is NonNullable<typeof review> => review !== null)
      const hasMore = pageSnap.size > size
      allowPublicCache(res, 60)
      res.json({
        stats: {
          reviewCount,
          reviewRatingSum,
          averageRating: reviewCount > 0 ? Math.round((reviewRatingSum / reviewCount) * 10) / 10 : 0,
        },
        reviews: pageReviews,
        nextBefore: hasMore && pageReviews.length > 0 ? pageReviews[pageReviews.length - 1].createdAt : null,
      })
      return
    }

    const reviewsSnapshot = await adminDb
      .collection('companies')
      .doc(companyDoc.id)
      .collection('reviews')
      .orderBy('createdAt', 'desc')
      .limit(80)
      .get()

    const reviews = reviewsSnapshot.docs
      .map((item) => mapPublicReview(item.id, item.data()))
      .filter((review): review is NonNullable<typeof review> => review !== null)
      .sort((left, right) => right.createdAt.localeCompare(left.createdAt))

    // Con menos de 80 reseñas se cuentan todas; con más, solo llegan las 80
    // últimas y la media sale de los contadores del restaurante.
    const allLoaded = reviewsSnapshot.size < 80
    const count = allLoaded && reviews.length > 0 ? reviews.length : reviewCount
    const ratingSum = allLoaded && reviews.length > 0
      ? reviews.reduce((sum, review) => sum + review.rating, 0)
      : reviewRatingSum
    const averageRating = count > 0 ? Math.round((ratingSum / count) * 10) / 10 : 0

    allowPublicCache(res, 60)
    res.json({
      stats: {
        reviewCount: count,
        reviewRatingSum: ratingSum,
        averageRating,
      },
      reviews,
    })
  } catch (error) {
    console.error('Public reviews load error:', error)
    res.status(500).json({ error: 'No se pudieron cargar las reseñas.' })
  }
})

/**
 * Ficha pública guardada 60 s en memoria por local: la web y la app precargan los
 * restaurantes de al lado (para deslizar sin esperas) y así no se multiplican las
 * lecturas. La CDN no comparte caché entre nodos ni entre instancias nuevas.
 */
const BOOKING_MEMO_MS = 60_000
const BOOKING_MEMO_MAX = 300
const bookingMemo = new Map<string, { at: number; body: unknown }>()

router.get('/:slug', async (req: Request<Record<string, string>>, res: Response) => {
  try {
    const memoKey = String(req.params.slug ?? '').trim().toLowerCase()
    const memo = bookingMemo.get(memoKey)
    if (memo && Date.now() - memo.at < BOOKING_MEMO_MS) {
      allowPublicCache(res, 60)
      res.json(memo.body)
      return
    }
    const record = await getCompanyRecordBySlug(req.params.slug)
    const company = record?.public

    if (!record || !company) {
      res.status(404).json({ error: 'Restaurante no encontrado.' })
      return
    }

    const tables = await loadBookableTables(company.id, company.planId)
    if (tables.length === 0 && !company.unclaimed && !company.showcase) {
      // Su ficha no ofrece «Reservar» hasta que tenga mesas: se le avisa (una vez por semana).
      const week = Math.floor(Date.now() / (7 * 24 * 60 * 60 * 1000))
      void createCompanyNotification(company.id, {
        type: 'setup_no_tables',
        title: 'Tus clientes no pueden reservar',
        body: 'Tu ficha no muestra «Reservar» porque aún no tienes mesas. Añádelas en Mesas y los clientes podrán reservar.',
        icon: '🪑',
        actionTab: 'tables',
        actionLabel: 'Añadir mesas',
        dedupeKey: `setup-no-tables-${week}`,
      }).catch(() => undefined)
    }

    allowPublicCache(res, 60)
    // Las reglas (si se puede reservar, avisos y fianza) se deciden aquí, no en la web ni en la app.
    const body = { company, tables, booking: buildBookingRules(record.data, tables.length) }
    if (bookingMemo.size >= BOOKING_MEMO_MAX) {
      const oldest = bookingMemo.keys().next().value
      if (oldest !== undefined) bookingMemo.delete(oldest)
    }
    bookingMemo.set(memoKey, { at: Date.now(), body })
    res.json(body)
  } catch (error) {
    console.error('Public booking load error:', error)
    res.status(500).json({ error: 'No se pudo cargar la información del restaurante.' })
  }
})

router.get('/:slug/availability', async (req: Request<Record<string, string>>, res: Response) => {
  try {
    const company = await getCompanyBySlug(req.params.slug)

    if (!company) {
      res.status(404).json({ error: 'Restaurante no encontrado.' })
      return
    }

    if (!companyAcceptsReservations(company.reservationMode)) {
      res.status(409).json({ error: 'Este restaurante no admite reservas.' })
      return
    }

    const dateParam = String(req.query.date ?? '')

    let date: Date

    try {
      date = parseBookingDate(dateParam)
    } catch {
      res.status(400).json({ error: 'Indica una fecha válida (YYYY-MM-DD).' })
      return
    }

    // El día es el de Madrid, no el del servidor (UTC): si no, las reservas de
    // después de medianoche caían en el día anterior.
    const { start: dayStart, end: dayEnd } = madridDayRange(date)

    const reservationsSnapshot = await adminDb
      .collection('reservations')
      .where('companyId', '==', company.id)
      .where('startTime', '>=', Timestamp.fromDate(dayStart))
      .where('startTime', '<', Timestamp.fromDate(dayEnd))
      .limit(600)
      .get()

    const reservations = reservationsSnapshot.docs
      .map((item) => {
        const data = item.data()
        const startTime = data.startTime?.toDate?.() as Date | undefined
        const endTime = data.endTime?.toDate?.() as Date | undefined

        if (!startTime || !endTime || data.status === 'cancelled') {
          return null
        }

        return {
          id: item.id,
          tableId: data.tableId as string,
          startTime: startTime.toISOString(),
          endTime: endTime.toISOString(),
          status: data.status as string,
        }
      })
      .filter((item): item is NonNullable<typeof item> => item !== null)

    // Horas y mesas libres (y, con ?promotionId=, qué horas permite la promo): se
    // calculan aquí, en hora de España; la web y la app solo las pintan.
    const tables = await loadBookableTables(company.id, company.planId)
    const slots = computeDaySlots({
      date,
      schedule: company.schedule,
      durationMinutes: company.timeSlotMinutes,
      tableIds: tables.map((table) => table.id),
      reservations: reservations.map((item) => ({ ...item, startTime: new Date(item.startTime), endTime: new Date(item.endTime) })),
    })
    const promotionParam = typeof req.query.promotionId === 'string' ? req.query.promotionId.trim() : ''
    let promotion: SlotPromotion | null = null
    if (promotionParam && /^[A-Za-z0-9_-]{1,120}$/.test(promotionParam)) {
      const promoSnap = await adminDb.collection('companies').doc(company.id).collection('promotions').doc(promotionParam).get()
      const data = promoSnap.data()
      if (data && data.active === true) {
        promotion = {
          type: String(data.type ?? ''),
          activeFromTime: String(data.activeFromTime ?? ''),
          activeToTime: String(data.activeToTime ?? ''),
          arrivalWindowMinutes: typeof data.arrivalWindowMinutes === 'number' ? data.arrivalWindowMinutes : null,
        }
      }
    }
    const availableTimes = slots.filter((slot) => slot.freeTableIds.length > 0).map((slot) => slot.time)

    // Cache corta: la disponibilidad cambia según entran reservas, pero la
    // reserva final está protegida por transacción (devuelve 409 si el hueco
    // se ocupó mientras tanto), así que unos segundos de desfase son seguros.
    allowPublicCache(res, 15)
    // Solo las horas y mesas libres: antes también iba la lista de reservas del día
    // (con sus ids), que nadie usa y no tiene por qué ser pública.
    res.json({
      date: dateParam,
      slots: slots.map((slot) => ({
        ...slot,
        promoReason: promotion && slot.freeTableIds.length > 0
          ? promoSlotReason(promotion, slot.time, date, availableTimes)
          : null,
      })),
      promoDayBlock: promotion ? promoDayBlockMessage(promotion, date) : null,
      promoTimeConstrained: promotion ? isPromoTimeConstrained(promotion) : false,
    })
  } catch (error) {
    console.error('Public availability error:', error)
    res.status(500).json({ error: 'No se pudo cargar la disponibilidad.' })
  }
})

router.post('/:slug/reservations', async (req: Request<Record<string, string>>, res: Response) => {
  try {
    const record = await getCompanyRecordBySlug(req.params.slug)

    if (!record) {
      res.status(404).json({ error: 'Restaurante no encontrado.' })
      return
    }

    // Si la reserva no sale (cualquier error de aquí abajo), la fianza ya autorizada en
    // la tarjeta se anula antes de contestar: antes se quedaba retenida hasta 7 días.
    const heldDepositId = typeof req.body?.depositPaymentIntentId === 'string' ? req.body.depositPaymentIntentId.trim() : ''
    const heldDepositAccount = typeof record.data.stripeAccountId === 'string' ? record.data.stripeAccountId : ''
    if (heldDepositId && heldDepositAccount) {
      const sendJson = res.json.bind(res)
      res.json = ((body: unknown) => {
        if (res.statusCode < 400) return sendJson(body)
        void releaseUnusedDepositPaymentIntent({
          paymentIntentId: heldDepositId,
          connectedAccountId: heldDepositAccount,
          companyId: record.id,
        })
          .catch((releaseError) => console.error('Release unused deposit error:', releaseError))
          .finally(() => sendJson(body))
        return res
      }) as typeof res.json
    }

    if (!companyAcceptsReservations(record.data.reservationMode ?? record.public.reservationMode)) {
      res.status(409).json({ error: 'Este restaurante no admite reservas.' })
      return
    }

    const company = record.public

    const customer = await resolveBookingCustomer(req)
    const securityConfig = await getSecurityConfig()

    // Sin cuenta, un bot podría llenar mesas o hacernos mandar correos a cualquiera.
    if (!customer && securityConfig.guestBookingCaptcha) {
      try {
        await requireRecaptcha(req.body?.recaptchaToken, 'booking', securityConfig.guestBookingMinScore)
      } catch (captchaError) {
        res.status(400).json({
          error: captchaError instanceof Error ? captchaError.message : 'No se pudo verificar que no eres un robot.',
        })
        return
      }
    }

    const {
      date: dateParam,
      time,
      tableId,
      clientName,
      clientEmail = '',
      clientPhone = '',
      pax,
      notes = '',
      promotionId: promotionIdRaw,
      depositPaymentIntentId: depositPaymentIntentIdRaw,
    } = req.body as Record<string, unknown>

    const name = customer
      ? customer.displayName
      : cleanDisplayName(asPlainText(clientName, 80, 'Tu nombre'))
    const guestNameProblem = customer ? null : displayNameError(name)
    if (guestNameProblem) {
      throw new InputError(guestNameProblem)
    }
    const email = customer
      ? customer.email
      : typeof clientEmail === 'string' ? clientEmail.trim().toLowerCase() : ''
    const phone = customer
      ? customer.phone
      : asOptionalTrimmed(clientPhone, 30)
    const notesText = asOptionalTrimmed(notes, 500).replace(/<[^>]*>/g, '')

    if (!isValidClientEmail(email)) {
      res.status(400).json({ error: 'Indica un correo electrónico válido.' })
      return
    }

    if (!customer && !phone) {
      res.status(400).json({ error: 'Indica un teléfono de contacto.' })
      return
    }

    // El restaurante tiene que poder llamar: «hola» o «123» no son un teléfono.
    if (!customer) {
      const digits = phone.replace(/\D/g, '')
      if (!/^\+?[\d\s().-]+$/.test(phone) || digits.length < 7 || digits.length > 15) {
        res.status(400).json({ error: 'Indica un teléfono válido (solo números, con prefijo si es de fuera).' })
        return
      }
    }

    const table = asId(tableId, 'El dato de la mesa')
    const bookingTime = asOptionalTrimmed(time, 8)
    if (!/^\d{2}:\d{2}$/.test(bookingTime)) {
      res.status(400).json({ error: 'Selecciona una hora.' })
      return
    }

    const guestCount = asInt(pax, 1, 50, 'El número de invitados')

    // Menú de grupo elegido: tiene que ser de este local y valer para ese número de personas.
    let groupMenu: ReturnType<typeof sanitizeGroupMenus>[number] | null = null
    const groupMenuId = typeof req.body?.groupMenuId === 'string' ? req.body.groupMenuId.trim() : ''
    if (groupMenuId) {
      groupMenu = sanitizeGroupMenus(record.data.groupMenus).find((menu) => menu.id === groupMenuId) ?? null
      if (!groupMenu) {
        res.status(400).json({ error: 'Ese menú de grupo ya no está disponible. Elige otro o reserva sin menú.' })
        return
      }
      if (guestCount < groupMenu.minPax) {
        res.status(400).json({ error: `El menú «${groupMenu.name}» es para ${groupMenu.minPax} personas o más.` })
        return
      }
    }
    const bookingDate = asDateYmd(dateParam)

    let date: Date

    try {
      date = parseBookingDate(bookingDate)
    } catch {
      res.status(400).json({ error: 'Fecha inválida.' })
      return
    }

    const tableSnap = await adminDb.collection('tables').doc(table).get()

    if (!tableSnap.exists || tableSnap.data()?.companyId !== company.id) {
      res.status(400).json({ error: 'Mesa no válida.' })
      return
    }
    // Solo las mesas que entran en el plan del local se pueden reservar.
    if (!(await loadBookableTables(company.id, company.planId)).some((item) => item.id === table)) {
      res.status(400).json({ error: 'Esta mesa no está disponible para reservar. Elige otra.' })
      return
    }

    const tableCapacity = (tableSnap.data()?.capacity as number) ?? 2

    if (guestCount > tableCapacity) {
      if (!customer || req.body?.useExtraPax !== true || guestCount > tableCapacity + 1) {
        res.status(400).json({ error: `Esta mesa admite hasta ${tableCapacity} personas.` })
        return
      }
    }

    try {
      // «Comer ahora»: vale una hora que no es de las fijas del local (o que empezó
      // hace unos minutos) si es hoy, dentro del margen y con el local abierto.
      await ensureBusinessRules()
      const rules = getBusinessRules()
      const nowWindow = { graceMinutes: rules.nowGraceMinutes, windowMinutes: rules.nowWindowMinutes }
      const isNowBooking = isNowBookingTime(date, bookingTime, company.schedule, company.timeSlotMinutes, nowWindow)
      if (!isNowBooking) assertReservationStartInFuture(date, bookingTime)
      if (
        securityConfig.maxBookingDaysAhead > 0
        && date.getTime() - Date.now() > securityConfig.maxBookingDaysAhead * 24 * 60 * 60 * 1000
      ) {
        throw new Error(`Solo se puede reservar con ${securityConfig.maxBookingDaysAhead} días de antelación como máximo.`)
      }
      // La mesa libre se comprueba igual al guardar (transacción), sea «ahora» o no.
      if (!isNowBooking) {
        assertReservationSlotValid(
          table,
          bookingTime,
          date,
          company.schedule,
          company.timeSlotMinutes,
          company.timeSlotMinutes,
          [],
        )
      }
    } catch (validationError) {
      res.status(409).json({
        error:
          validationError instanceof Error
            ? validationError.message
            : 'Horario no disponible.',
      })
      return
    }

    const startTime = combineDateAndTime(date, bookingTime)
    const endTime = new Date(startTime.getTime() + company.timeSlotMinutes * 60000)

    // Tope por persona: como mucho MAX_ACTIVE_BOOKINGS_PER_DAY reservas activas en el
    // mismo local el mismo día (evita que alguien acapare mesas). Usa el índice
    // clientEmail + startTime y solo lee las reservas de esa persona ese día.
    {
      const { start: dayStart, end: dayEnd } = madridDayRange(date)
      const sameDay = await adminDb.collection('reservations')
        .where('clientEmail', '==', email)
        .where('startTime', '>=', Timestamp.fromDate(dayStart))
        .where('startTime', '<', Timestamp.fromDate(dayEnd))
        .limit(50)
        .get()
      if (reachedBookingLimit(sameDay.docs.map((docSnap) => docSnap.data()), company.id)) {
        res.status(409).json({ error: bookingLimitMessage() })
        return
      }
    }

    let promotionId: string | null = null
    let minimumSpendCents: number | null = null
    let promotionVisitStatus: 'pending' | 'n/a' | undefined

    if (typeof promotionIdRaw === 'string' && promotionIdRaw.trim()) {
      const promoSnap = await adminDb
        .collection('companies')
        .doc(company.id)
        .collection('promotions')
        .doc(promotionIdRaw.trim())
        .get()

      if (!promoSnap.exists) {
        res.status(400).json({ error: 'La promoción indicada no existe.' })
        return
      }

      const promoData = promoSnap.data()!

      if (promoData.active !== true) {
        res.status(400).json({ error: 'Esta promoción ya no está activa.' })
        return
      }

      promotionId = promoSnap.id

      if (await isPromoLockedForBooking(customer?.uid ?? null, email)) {
        res.status(403).json({ error: PROMO_LOCK_BOOKING_MESSAGE })
        return
      }

      if (isPromotionSoldOut(promoData)) {
        res.status(409).json({ error: 'Esta promoción está agotada. Puedes reservar sin ella.' })
        return
      }

      const claimLimit = readMaxClaimsPerCustomer(promoData)
      if (
        claimLimit != null
        && await countCustomerPromotionReservations(company.id, promotionId, email) >= claimLimit
      ) {
        res.status(409).json({ error: `${customerLimitMessage(claimLimit)} Puedes reservar sin la promoción.` })
        return
      }

      // Promos con horario: la hora tiene que estar dentro de la franja (y, con asistencia
      // puntual, ser la primera libre). Antes solo lo comprobaban la web y la app.
      const slotPromotion: SlotPromotion = {
        type: String(promoData.type ?? ''),
        activeFromTime: String(promoData.activeFromTime ?? ''),
        activeToTime: String(promoData.activeToTime ?? ''),
        arrivalWindowMinutes: typeof promoData.arrivalWindowMinutes === 'number' ? promoData.arrivalWindowMinutes : null,
      }
      if (isPromoTimeConstrained(slotPromotion)) {
        const { start: dayStart, end: dayEnd } = madridDayRange(date)
        const [daySnap, dayTables] = await Promise.all([
          adminDb.collection('reservations')
            .where('companyId', '==', company.id)
            .where('startTime', '>=', Timestamp.fromDate(dayStart))
            .where('startTime', '<', Timestamp.fromDate(dayEnd))
            .limit(600)
            .get(),
          loadBookableTables(company.id, company.planId),
        ])
        const dayReservations = daySnap.docs.flatMap((docSnap) => {
          const data = docSnap.data()
          const startTime = data.startTime?.toDate?.() as Date | undefined
          const endTime = data.endTime?.toDate?.() as Date | undefined
          if (!startTime || !endTime || data.status === 'cancelled') return []
          return [{ id: docSnap.id, tableId: String(data.tableId ?? ''), startTime, endTime, status: String(data.status ?? '') }]
        })
        const freeTimes = computeDaySlots({
          date,
          schedule: company.schedule,
          durationMinutes: company.timeSlotMinutes,
          tableIds: dayTables.map((item) => item.id),
          reservations: dayReservations,
        }).filter((slot) => slot.freeTableIds.length > 0).map((slot) => slot.time)
        const reason = promoSlotReason(slotPromotion, bookingTime, date, freeTimes)
        if (reason) {
          res.status(409).json({ error: reason })
          return
        }
      }

      if (
        promoData.minimumSpendEnabled === true
        && typeof promoData.minimumSpendCents === 'number'
        && promoData.minimumSpendCents > 0
      ) {
        minimumSpendCents = promoData.minimumSpendCents
        promotionVisitStatus = 'pending'
      }
    }

    const reservationData: Record<string, unknown> = {
      companyId: company.id,
      tableId: table,
      clientName: name,
      clientEmail: email,
      clientPhone: phone,
      pax: guestCount,
      notes: groupMenu ? [groupMenuNoteLine(groupMenu, guestCount), notesText].filter(Boolean).join('\n').slice(0, 700) : notesText,
      startTime: Timestamp.fromDate(startTime),
      endTime: Timestamp.fromDate(endTime),
      status: 'completed',
      cancelToken: randomUUID(),
      schemaVersion: 1,
      createdAt: Timestamp.now(),
    }

    if (promotionId) {
      reservationData.promotionId = promotionId
    }

    if (groupMenu) {
      reservationData.groupMenu = { id: groupMenu.id, name: groupMenu.name, pricePerPersonCents: groupMenu.pricePerPersonCents }
    }

    if (minimumSpendCents !== null) {
      reservationData.minimumSpendCents = minimumSpendCents
    }

    if (promotionVisitStatus) {
      reservationData.promotionVisitStatus = promotionVisitStatus
    }

    // «No quiero recibir ofertas» al reservar (ley de comercio electrónico, art. 21):
    // este correo sale sin ofertas y la baja vale para los siguientes.
    if (req.body?.marketingOptOut === true) {
      reservationData.marketingOptOut = true
    }

    // Origen: cliente con cuenta o invitado (para el filtro de confianza de premios).
    reservationData.source = customer ? 'customer' : 'guest'
    if (customer) {
      reservationData.customerUid = customer.uid
    }

    const stripeAccountId = typeof record.data.stripeAccountId === 'string'
      ? record.data.stripeAccountId
      : null
    const reservationDepositCents = depositAmountCents(depositRuleFromCompany(record.data), guestCount)

    const skipDeposit = req.body?.useDepositPass === true && reservationDepositCents > 0
    const useExtraPax = req.body?.useExtraPax === true && guestCount > tableCapacity

    if ((skipDeposit || useExtraPax) && !customer) {
      res.status(401).json({ error: 'Inicia sesión para usar este ítem.' })
      return
    }

    if (reservationDepositCents > 0 && !skipDeposit && depositStartTooFar(startTime)) {
      res.status(409).json({ error: depositTooFarMessage() })
      return
    }

    if (reservationDepositCents > 0 && !skipDeposit) {
      const depositPaymentIntentId = typeof depositPaymentIntentIdRaw === 'string'
        ? depositPaymentIntentIdRaw.trim()
        : ''

      if (!depositPaymentIntentId || !stripeAccountId) {
        res.status(400).json({ error: 'Debes autorizar la fianza antes de confirmar la reserva.' })
        return
      }

      try {
        await verifyDepositPaymentIntent({
          paymentIntentId: depositPaymentIntentId,
          connectedAccountId: stripeAccountId,
          expectedAmountCents: reservationDepositCents,
          companyId: record.id,
        })
      } catch (depositError) {
        console.error('Public reservation deposit verification error:', depositError)
        res.status(400).json({
          error: depositError instanceof Error
            ? depositError.message
            : 'No se pudo verificar la fianza.',
        })
        return
      }

      // Una fianza (PaymentIntent) no puede respaldar más de una reserva.
      const reusedDeposit = await adminDb
        .collection('reservations')
        .where('depositPaymentIntentId', '==', depositPaymentIntentId)
        .limit(1)
        .get()
      if (!reusedDeposit.empty) {
        res.status(409).json({ error: 'Esa fianza ya está asociada a otra reserva.' })
        return
      }

      reservationData.depositAmountCents = reservationDepositCents
      reservationData.depositPaymentIntentId = depositPaymentIntentId
      reservationData.depositStatus = 'authorized'
    }

    const reservationRef = adminDb.collection('reservations').doc()
    const depositClaim = typeof reservationData.depositPaymentIntentId === 'string'
      ? depositClaimRef(reservationData.depositPaymentIntentId)
      : undefined
    if (useExtraPax) {
      // Para devolver la carta si cancela con 24 h o más de antelación.
      reservationData.usedExtraPax = true
    }
    if (customer && skipDeposit) {
      // Igual con el Salvoconducto: se devuelve si cancela con tiempo.
      reservationData.usedDepositPass = true
    }

    let consumedInventory: Record<string, number> | null = null

    try {
      if (customer && (skipDeposit || useExtraPax)) {
        const userRef = adminDb.collection('users').doc(customer.uid)
        const statsRef = userGamificationRef(customer.uid)
        const state = await createReservationWithOccupiedSlot({
          reservationRef,
          claimRef: depositClaim,
          reservationData,
          companyId: company.id,
          tableId: table,
          startTime,
          endTime,
          prepare: async (transaction) => {
            const [userSnap, statsSnap] = await Promise.all([
              transaction.get(userRef),
              transaction.get(statsRef),
            ])
            let next = readGamificationFromDocs(statsSnap.data(), userSnap.data())
            if (useExtraPax) {
              next = consumeInventoryItem(next, EXTRA_PAX_ITEM_ID, 1)
            }
            if (skipDeposit) {
              next = consumeInventoryItem(next, DEPOSIT_PASS_ITEM_ID, 1)
            }
            return next
          },
          apply: (transaction, state) => {
            writeGamification(transaction, customer.uid, state)
          },
        })
        consumedInventory = state ? numberRecord(state.inventory) : null
      } else {
        await createReservationWithOccupiedSlot({
          reservationRef,
          claimRef: depositClaim,
          reservationData,
          companyId: company.id,
          tableId: table,
          startTime,
          endTime,
        })
      }
    } catch (itemError) {
      if (itemError instanceof SlotUnavailableError) {
        res.status(409).json({ error: itemError.message })
        return
      }
      if (depositClaim && isAlreadyExistsError(itemError)) {
        res.status(409).json({ error: 'Esa fianza ya está asociada a otra reserva.' })
        return
      }
      const message = itemError instanceof Error ? itemError.message : 'No se pudo crear la reserva.'
      if (message === 'No te quedan cartas de este tipo.') {
        res.status(403).json({ error: message })
        return
      }
      throw itemError
    }

    res.status(201).json({
      id: reservationRef.id,
      message: 'Hemos recibido tu reserva.',
      ...(consumedInventory ? { inventory: consumedInventory } : {}),
    })

    if (req.body?.marketingOptOut === true && email) {
      void recordMarketingOptOut(email, 'booking_form')
        .catch((optOutError) => console.error('Booking marketing opt-out error:', optOutError))
    }

    if (customer) {
      try {
        const photoUrl = companyMainPhoto(record.data)

        await createReservationInvites({
          reservationId: reservationRef.id,
          startTime,
          pax: guestCount,
          companyId: company.id,
          companyName: company.name,
          companySlug: company.slug,
          companyPhotoUrl: photoUrl,
          fromUid: customer.uid,
          fromDisplayName: customer.displayName,
          fromPhotoUrl: customer.photoUrl,
          inviteeUids: req.body?.inviteeUids,
        })
      } catch (inviteError) {
        console.error('Public reservation invites error:', inviteError)
      }
    }
  } catch (error) {
    if (error instanceof InputError) {
      res.status(400).json({ error: error.message })
      return
    }
    if (error instanceof SlotUnavailableError) {
      res.status(409).json({ error: error.message })
      return
    }
    console.error('Public reservation error:', error)
    res.status(500).json({ error: 'No se pudo crear la reserva.' })
  }
})

router.get('/cancel/preview', async (req: Request<Record<string, string>>, res: Response) => {
  try {
    const token = typeof req.query.token === 'string' ? req.query.token.trim().slice(0, 80) : ''

    if (!token) {
      res.status(400).json({ error: 'Enlace de cancelación no válido.' })
      return
    }

    const reservationRecord = await findReservationByCancelToken(token)

    if (!reservationRecord) {
      res.status(404).json({ error: 'No encontramos ninguna reserva con este enlace.' })
      return
    }

    const reservation = reservationRecord.data
    const companyId = typeof reservation.companyId === 'string' ? reservation.companyId : null
    let companyName = ''
    let depositCancellationHours: number | null = null

    if (companyId) {
      const companySnap = await adminDb.collection('companies').doc(companyId).get()
      const companyData = companySnap.data()
      companyName = typeof companyData?.name === 'string' ? companyData.name : ''
      depositCancellationHours = typeof companyData?.depositCancellationHours === 'number'
        ? companyData.depositCancellationHours
        : null
    }

    const startTimeValue = reservation.startTime as { toDate?: () => Date } | undefined
    const startTime = startTimeValue && typeof startTimeValue.toDate === 'function'
      ? startTimeValue.toDate().toISOString()
      : null
    const depositPreview = previewDepositCancellation({
      reservation,
      depositCancellationHours,
    })
    const cancelVerdict = evaluateClientCancellation(reservation)
    const xpPenalty = !cancelVerdict.ok
      ? null
      : await previewCancellationPenalty(reservation as Record<string, unknown>, reservationRecord.id)
    const cancelShieldCount = !cancelVerdict.ok
      ? 0
      : await previewCancelShieldCount(reservation as Record<string, unknown>)

    res.json({
      companyName,
      clientName: typeof reservation.clientName === 'string' ? reservation.clientName : '',
      pax: typeof reservation.pax === 'number' ? reservation.pax : null,
      startTime,
      status: typeof reservation.status === 'string' ? reservation.status : 'completed',
      alreadyCancelled: reservation.status === 'cancelled',
      canCancel: cancelVerdict.ok,
      cancelBlockedReason: cancelVerdict.ok ? null : cancelVerdict.error,
      depositAmountCents: depositPreview.depositAmountCents,
      depositCancellationHours,
      hasAuthorizedDeposit: depositPreview.hasAuthorizedDeposit,
      willChargeDeposit: depositPreview.willCaptureDeposit,
      xpPenalty: xpPenalty
        ? {
            xpLost: xpPenalty.xpLost,
            percent: xpPenalty.percent,
            strikeCount: xpPenalty.strikeCount,
            nextPercent: xpPenalty.nextPercent,
            promoLocked: xpPenalty.promoLocked,
            justLocked: xpPenalty.justLocked,
            warning: xpPenalty.warning,
            xpAfter: xpPenalty.xpAfter,
            xpBefore: xpPenalty.xpBefore,
            // Sin esto, la web y la app no sabían que cancelar con 24 h o más es gratis.
            free: xpPenalty.free === true,
          }
        : null,
      hasCustomerAccount: Boolean(xpPenalty),
      cancelShieldCount,
      freeCancelHours: getBusinessRules().freeCancelHours,
    })
  } catch (error) {
    console.error('Public reservation cancel preview error:', error)
    res.status(500).json({ error: 'No se pudo cargar la información de cancelación.' })
  }
})

const CANCEL_LOCK_MS = 2 * 60 * 1000

router.post('/cancel', async (req: Request<Record<string, string>>, res: Response) => {
  let releaseCancelLockSafely: (() => Promise<unknown>) | null = null
  try {
    const token = typeof req.body?.token === 'string' ? req.body.token.trim() : ''

    if (!token) {
      res.status(400).json({ error: 'Enlace de cancelación no válido.' })
      return
    }

    const reservationRecord = await findReservationByCancelToken(token)

    if (!reservationRecord) {
      res.status(404).json({ error: 'No encontramos ninguna reserva con este enlace.' })
      return
    }

    const reservationRef = reservationRecord.ref
    const reservation = reservationRecord.data

    // Se reserva la cancelación en una transacción: dos clics o dos pestañas no
    // pueden procesar la fianza ni restar XP dos veces.
    const claim = await adminDb.runTransaction(async (transaction) => {
      const snap = await transaction.get(reservationRef)
      const current = snap.data() ?? {}
      const verdict = evaluateClientCancellation(current)
      if (!verdict.ok) {
        return verdict
      }
      const lockedAt = (current.cancelLockAt as { toMillis?: () => number } | undefined)?.toMillis?.() ?? 0
      if (Date.now() - lockedAt < CANCEL_LOCK_MS) {
        return {
          ok: false as const,
          status: 409 as const,
          error: 'Ya estamos procesando la cancelación de esta reserva.',
        }
      }
      transaction.update(reservationRef, { cancelLockAt: Timestamp.now() })
      return { ok: true as const }
    })

    if (!claim.ok) {
      res.status(claim.status).json({ error: claim.error })
      return
    }

    releaseCancelLockSafely = () => reservationRef
      .update({ cancelLockAt: FieldValue.delete() })
      .catch(() => undefined)

    let depositOutcome: DepositCancelOutcome = 'none'
    let depositAmountCents: number | null = typeof reservation.depositAmountCents === 'number'
      ? reservation.depositAmountCents
      : null

    if (typeof reservation.companyId === 'string') {
      const companyData = await readCompanyOps(reservation.companyId)
      const stripeAccountId = companyData?.stripeAccountId as string | undefined
      const depositCancellationHours = typeof companyData?.depositCancellationHours === 'number'
        ? companyData.depositCancellationHours
        : null

      depositOutcome = await processReservationDepositOnCancel({
        reservationId: reservationRecord.id,
        reservation,
        stripeAccountId,
        depositCancellationHours,
      })
    }

    const useCancelShield = req.body?.useCancelShield === true

    await reservationRef.update({
      status: 'cancelled',
      cancelledBy: 'client',
      cancelShieldRequested: useCancelShield,
      cancelLockAt: FieldValue.delete(),
      updatedAt: Timestamp.now(),
    })

    try {
      await cancelInvitesForReservation(reservationRecord.id)
    } catch (inviteError) {
      console.error('Cancel reservation invites error:', inviteError)
    }

    let penalty = null
    try {
      const notified = await notifyReservationCancelled(
        reservationRecord.id,
        {
          ...reservation,
          status: 'cancelled',
          cancelledBy: 'client',
          cancelShieldRequested: useCancelShield,
        },
        'client',
      )
      penalty = notified.penalty
    } catch (notificationError) {
      console.error('Cancel notification error:', notificationError)
    }

    res.json({
      message: buildPublicCancelSuccessMessage(depositOutcome, depositAmountCents),
      depositOutcome,
      depositCharged: depositOutcome === 'captured',
      xpPenalty: penalty
        ? {
            xpLost: penalty.xpLost,
            percent: penalty.percent,
            strikeCount: penalty.strikeCount,
            nextPercent: penalty.nextPercent,
            promoLocked: penalty.promoLocked,
            justLocked: penalty.justLocked,
            warning: penalty.warning,
            xpAfter: penalty.xpAfter,
            xpBefore: penalty.xpBefore,
            shielded: penalty.shielded === true,
            free: penalty.free === true,
          }
        : null,
    })
  } catch (error) {
    await releaseCancelLockSafely?.()
    console.error('Public reservation cancel error:', error)
    res.status(500).json({
      error: error instanceof Error
        ? error.message
        : 'No se pudo cancelar la reserva.',
    })
  }
})

export default router
