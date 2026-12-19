import { PIN_ATTEMPTS_MESSAGE, takePromotionPinAttempt } from '../security/rateLimit.ts'
import { buildBookingRules } from '../reservations/bookingRules.ts'
import { countBookableTables } from '../data/companyTables.ts'
import { Router, type Request, type Response } from 'express'
import { adminDb } from '../firebase-admin.ts'
import { RequestAuthError, verifyCustomerUid } from '../auth/verifyRequest.ts'
import { createRateLimit } from '../middleware/rateLimit.ts'
import { PIN_LOCKED_MESSAGE, isPromotionPinLocked, recordWrongPromotionPin, resolveCompanyPromotionPin } from '../utils/companyPromotionPin.ts'
import { normalizePromotionPinCode } from '../utils/promotionPin.ts'
import { parseCompanyReservationMode } from '../utils.ts'
import { clampPromotionsToPlan, parseStoredPlanId, planAllowsPromotions } from '../company/planLimits.ts'
import { allowPublicCache } from '../security/httpCache.ts'
import { readMaxClaimsPerCustomer } from '../promotions/customerPromotionUses.ts'
import { getBusinessRules } from '../config/businessRules.ts'
import { loadPromotionPopularity } from '../promotions/promotionPopularity.ts'
import { isShowcaseCompany, SHOWCASE_BLOCKED } from '../company/unclaimedListing.ts'

const router = Router()
const validatePinRateLimit = createRateLimit(10, 60_000)

interface PromotionOfferConfig {
  kind: string
  bundleGet: number | null
  bundlePay: number | null
  discountPercent: number | null
  fixedPriceCents: number | null
  customLabel: string
}

interface PromotionProductRef {
  nodeId: string
  name: string
  photoUrl: string
}

export interface PublicPromotionPayload {
  id: string
  companyId: string
  companyName: string
  companySlug: string
  companyPhotoUrl: string
  companyLatitude: number | null
  companyLongitude: number | null
  type: string
  title: string
  description: string
  photoUrl: string
  offer: PromotionOfferConfig | null
  productRefs: PromotionProductRef[]
  requiredReservations: number | null
  minimumSpendEnabled: boolean
  minimumSpendCents: number | null
  activeFromTime: string
  activeToTime: string
  arrivalWindowMinutes: number | null
  maxRedemptions: number | null
  currentRedemptions: number
  maxClaimsPerCustomer: number | null
  claimWindowEnabled: boolean
  detail: string
  highlight: string
  reservationMode: 'required' | 'optional' | 'none'
  /** Lo decide el servidor (modo del local y mesas): si se puede reservar ahora por Lunelia. */
  canReserve: boolean
  /** Cómo se completa una promo de visita en este local. */
  completePath: 'choose' | 'reserve' | 'consume'
  /**
   * Lo que «triunfa»: visitas, escaneos y canjes de este mes (y la mitad del pasado),
   * con sus pesos. Lo usa la app y la web para ordenar las promos.
   */
  popularity?: number
}

function normalizeOffer(data: FirebaseFirestore.DocumentData): PromotionOfferConfig | null {
  const raw = data.offer
  if (raw && typeof raw === 'object') {
    const offer = raw as Partial<PromotionOfferConfig>
    return {
      kind: typeof offer.kind === 'string' ? offer.kind : 'custom',
      bundleGet: typeof offer.bundleGet === 'number' ? offer.bundleGet : null,
      bundlePay: typeof offer.bundlePay === 'number' ? offer.bundlePay : null,
      discountPercent: typeof offer.discountPercent === 'number' ? offer.discountPercent : null,
      fixedPriceCents: typeof offer.fixedPriceCents === 'number' ? offer.fixedPriceCents : null,
      customLabel: typeof offer.customLabel === 'string' ? offer.customLabel : '',
    }
  }

  if (typeof data.offerHighlight === 'string' && data.offerHighlight.trim()) {
    return {
      kind: 'custom',
      bundleGet: null,
      bundlePay: null,
      discountPercent: null,
      fixedPriceCents: null,
      customLabel: data.offerHighlight.trim(),
    }
  }

  return null
}

function normalizeProductRefs(data: FirebaseFirestore.DocumentData): PromotionProductRef[] {
  if (!Array.isArray(data.productRefs)) {
    return []
  }

  return data.productRefs
    .map((entry) => {
      if (!entry || typeof entry !== 'object') {
        return null
      }

      const ref = entry as Partial<PromotionProductRef>
      if (typeof ref.nodeId !== 'string' || !ref.nodeId.trim()) {
        return null
      }

      return {
        nodeId: ref.nodeId,
        name: typeof ref.name === 'string' ? ref.name : '',
        photoUrl: typeof ref.photoUrl === 'string' ? ref.photoUrl : '',
      }
    })
    .filter((entry): entry is PromotionProductRef => entry !== null)
}

function formatOfferBadge(offer: PromotionOfferConfig): string {
  switch (offer.kind) {
    case 'bundle':
      return offer.bundleGet && offer.bundlePay ? `${offer.bundleGet}×${offer.bundlePay}` : 'Oferta'
    case 'discount':
      return offer.discountPercent != null ? `${offer.discountPercent}% Descuento` : 'Descuento'
    case 'fixed_price':
      return offer.fixedPriceCents != null
        ? `${(offer.fixedPriceCents / 100).toFixed(2).replace('.', ',')} €`
        : 'Precio especial'
    case 'second_unit':
      return offer.discountPercent != null ? `2ª ${offer.discountPercent}% dto.` : '2ª unidad'
    case 'free_item':
      return 'GRATIS'
    case 'custom':
      return offer.customLabel.trim() || 'Promo'
    default:
      return 'Promo'
  }
}

function formatReservationCount(count: number): string {
  return count === 1 ? '1 reserva o consumo' : `${count} reservas o consumos`
}

function buildHighlight(
  data: FirebaseFirestore.DocumentData,
  offer: PromotionOfferConfig | null,
): string {
  if (offer && offer.kind !== 'custom') {
    return formatOfferBadge(offer)
  }

  if (offer?.kind === 'custom') {
    if (offer.customLabel.trim()) {
      return offer.customLabel.trim()
    }
    if (data.type === 'reservation_ladder' && typeof data.requiredReservations === 'number') {
      return formatReservationCount(data.requiredReservations)
    }
  }

  if (data.type === 'reservation_ladder' && typeof data.requiredReservations === 'number') {
    return formatReservationCount(data.requiredReservations)
  }

  if (data.type === 'time_limited') {
    const max = data.maxRedemptions as number | null
    if (max) {
      return `${Math.max(0, max - ((data.currentRedemptions as number) ?? 0))} plazas`
    }
    return 'Limitado'
  }

  if (data.type === 'standard') {
    return 'Siempre'
  }

  return 'Puntual'
}

function buildDetail(data: FirebaseFirestore.DocumentData): string {
  if (data.type === 'reservation_ladder' && typeof data.requiredReservations === 'number') {
    return formatReservationCount(data.requiredReservations)
  }

  if (data.type === 'time_limited') {
    const from = (data.activeFromTime as string) ?? ''
    const to = (data.activeToTime as string) ?? ''
    return `${from}-${to}`.replace(/^-|-$/g, '').trim() || 'Tiempo limitado'
  }

  if (data.type === 'attendance') {
    return `${typeof data.arrivalWindowMinutes === 'number' ? data.arrivalWindowMinutes : 30} min`
  }

  if (data.type === 'standard') {
    return 'Siempre disponible'
  }

  return ''
}

function companyPhotoFromData(companyData: FirebaseFirestore.DocumentData): string {
  const photos = Array.isArray(companyData.photos) ? companyData.photos : []
  const logoUrl = (companyData.logoUrl as string) ?? ''
  const mainPhotoIndex = typeof companyData.mainPhotoIndex === 'number'
    ? Math.max(0, Math.min(photos.length - 1, companyData.mainPhotoIndex))
    : 0
  return (photos[mainPhotoIndex] as string) ?? (photos[0] as string) ?? logoUrl
}

function mapPromotionPayload(
  promotionDoc: FirebaseFirestore.QueryDocumentSnapshot,
  companyDoc: FirebaseFirestore.DocumentSnapshot,
  bookableTables: number,
): PublicPromotionPayload {
  const companyData = companyDoc.data() ?? {}
  const booking = buildBookingRules(companyData, bookableTables)
  const data = promotionDoc.data()
  const offer = normalizeOffer(data)
  const productRefs = normalizeProductRefs(data)
  const companyPhotoUrl = companyPhotoFromData(companyData)
  const productPhoto = productRefs.find((ref) => ref.photoUrl.trim())?.photoUrl ?? ''

  return {
    id: promotionDoc.id,
    companyId: companyDoc.id,
    companyName: (companyData.name as string) ?? 'Restaurante',
    companySlug: (companyData.slug as string) ?? '',
    companyPhotoUrl,
    companyLatitude: typeof companyData.latitude === 'number' ? companyData.latitude : null,
    companyLongitude: typeof companyData.longitude === 'number' ? companyData.longitude : null,
    type: (data.type as string) ?? 'time_limited',
    title: (data.title as string) ?? '',
    description: (data.description as string) ?? '',
    photoUrl: (data.photoUrl as string) ?? productPhoto ?? companyPhotoUrl,
    offer,
    productRefs,
    requiredReservations: typeof data.requiredReservations === 'number'
      ? data.requiredReservations
      : null,
    minimumSpendEnabled: data.minimumSpendEnabled === true,
    minimumSpendCents: typeof data.minimumSpendCents === 'number'
      ? data.minimumSpendCents
      : null,
    activeFromTime: (data.activeFromTime as string) ?? '',
    activeToTime: (data.activeToTime as string) ?? '',
    arrivalWindowMinutes: typeof data.arrivalWindowMinutes === 'number'
      ? data.arrivalWindowMinutes
      : null,
    maxRedemptions: typeof data.maxRedemptions === 'number' ? data.maxRedemptions : null,
    currentRedemptions: typeof data.currentRedemptions === 'number' ? data.currentRedemptions : 0,
    maxClaimsPerCustomer: readMaxClaimsPerCustomer(data),
    claimWindowEnabled: data.claimWindowEnabled === true,
    detail: buildDetail(data),
    highlight: buildHighlight(data, offer),
    reservationMode: parseCompanyReservationMode(companyData.reservationMode),
    canReserve: booking.canReserve,
    completePath: booking.completePath,
  }
}

async function loadPromotionsForCompany(
  companyDoc: FirebaseFirestore.QueryDocumentSnapshot | FirebaseFirestore.DocumentSnapshot,
): Promise<PublicPromotionPayload[]> {
  const planId = parseStoredPlanId(companyDoc.data()?.planId)
  if (!planAllowsPromotions(planId)) {
    return []
  }
  const promotionsSnapshot = await companyDoc.ref
    .collection('promotions')
    .where('active', '==', true)
    .limit(40)
    .get()

  const tables = await countBookableTables(companyDoc.id, companyDoc.data()?.planId)
  return clampPromotionsToPlan(promotionsSnapshot.docs, planId, (docSnap) => docSnap.data().type)
    .map((promotionDoc) => mapPromotionPayload(promotionDoc, companyDoc, tables))
}

router.post('/validate-pin', validatePinRateLimit, async (req: Request, res: Response) => {
  try {
    const customer = await verifyCustomerUid(req)

    const { companyId, pin } = req.body as { companyId?: string; pin?: string }
    const normalizedCompanyId = String(companyId ?? '').trim()
    const normalizedPin = normalizePromotionPinCode(String(pin ?? ''))

    if (!normalizedCompanyId) {
      res.status(400).json({ error: 'Restaurante no válido.' })
      return
    }

    if (normalizedPin.length !== 4) {
      res.status(400).json({ error: 'El código PIN debe tener 4 dígitos.' })
      return
    }

    const companyRef = adminDb.collection('companies').doc(normalizedCompanyId)
    const companySnap = await companyRef.get()

    if (!companySnap.exists) {
      res.status(404).json({ error: 'Restaurante no encontrado.' })
      return
    }
    if (isShowcaseCompany(companySnap.data())) {
      res.status(403).json({ error: SHOWCASE_BLOCKED })
      return
    }

    if (!(await takePromotionPinAttempt(customer.uid, normalizedCompanyId))) {
      res.status(429).json({ error: PIN_ATTEMPTS_MESSAGE })
      return
    }
    if (await isPromotionPinLocked(companyRef)) {
      res.status(429).json({ error: PIN_LOCKED_MESSAGE })
      return
    }
    const currentPin = await resolveCompanyPromotionPin(companyRef, companySnap.data()!)
    if (currentPin !== normalizedPin) await recordWrongPromotionPin(companyRef)
    res.json({ valid: currentPin === normalizedPin })
  } catch (error) {
    const unauthorized = error instanceof RequestAuthError
    if (!unauthorized) console.error('Validate promotion pin error:', error)
    res.status(unauthorized ? 401 : 500).json({
      error: unauthorized ? error.message : 'No se pudo validar el código PIN.',
    })
  }
})

/**
 * Promos activas de todos los locales (respetando plan y locales desactivados).
 * Se guardan 2 minutos en memoria: la pantalla de inicio, Promos y la ficha las
 * piden a menudo y cada vez se leían promos, locales y mesas.
 */
const ACTIVE_PROMOTIONS_CACHE_MS = 2 * 60_000
let activePromotionsCache: { at: number; promise: Promise<PublicPromotionPayload[]> } | null = null

export function loadActivePromotionPayloads(): Promise<PublicPromotionPayload[]> {
  if (activePromotionsCache && Date.now() - activePromotionsCache.at < ACTIVE_PROMOTIONS_CACHE_MS) {
    return activePromotionsCache.promise
  }
  const promise = readActivePromotionPayloads()
  activePromotionsCache = { at: Date.now(), promise }
  promise.catch(() => {
    activePromotionsCache = null
  })
  return promise
}

const ACTIVE_PROMOTIONS_PAGE = 300

/**
 * Todas las promos activas, por tandas. Antes se leían solo 80 para toda España: con
 * más locales, las demás no salían en «Promos» (ni en su mapa, ni en «Mis reservas»).
 * El tope está en la base de datos (publicPromotionsMax).
 */
async function readActivePromotionDocs(): Promise<FirebaseFirestore.QueryDocumentSnapshot[]> {
  const max = getBusinessRules().publicPromotionsMax
  const docs: FirebaseFirestore.QueryDocumentSnapshot[] = []
  let last: FirebaseFirestore.QueryDocumentSnapshot | null = null
  while (docs.length < max) {
    let query = adminDb
      .collectionGroup('promotions')
      .where('active', '==', true)
      .orderBy('__name__')
      .limit(Math.min(ACTIVE_PROMOTIONS_PAGE, max - docs.length))
    if (last) query = query.startAfter(last)
    const page = await query.get()
    docs.push(...page.docs)
    if (page.size < ACTIVE_PROMOTIONS_PAGE) break
    last = page.docs[page.docs.length - 1]
  }
  return docs
}

async function readActivePromotionPayloads(): Promise<PublicPromotionPayload[]> {
  const activeSnap = { docs: await readActivePromotionDocs() }

  const companyIds = [...new Set(
    activeSnap.docs.map((docSnap) => docSnap.ref.parent.parent?.id).filter(Boolean),
  )] as string[]
  const companyRefs = companyIds.map((companyId) => adminDb.collection('companies').doc(companyId))
  const companySnaps = companyRefs.length > 0
    ? await adminDb.getAll(...companyRefs)
    : []
  const companiesById = new Map(companySnaps.filter((snap) => snap.exists).map((snap) => [snap.id, snap]))

  const docsByCompany = new Map<string, FirebaseFirestore.QueryDocumentSnapshot[]>()
  for (const promotionDoc of activeSnap.docs) {
    const companyId = promotionDoc.ref.parent.parent?.id
    if (companyId) {
      docsByCompany.set(companyId, [...(docsByCompany.get(companyId) ?? []), promotionDoc])
    }
  }

  const tableCounts = new Map(await Promise.all(
    [...companiesById.values()].map(async (snap) => [snap.id, await countBookableTables(snap.id, snap.data()?.planId)] as const),
  ))
  const promotions = [...docsByCompany].flatMap(([companyId, promotionDocs]) => {
    const companySnap = companiesById.get(companyId)
    const planId = parseStoredPlanId(companySnap?.data()?.planId)
    // Las promos del local de ejemplo solo se ven en su ficha, no en «Promos».
    if (!companySnap || companySnap.data()?.deactivated === true || isShowcaseCompany(companySnap.data()) || !planAllowsPromotions(planId)) {
      return []
    }
    return clampPromotionsToPlan(promotionDocs, planId, (docSnap) => docSnap.data().type)
      .map((promotionDoc) => mapPromotionPayload(promotionDoc, companySnap, tableCounts.get(companyId) ?? 0))
  })

  const popularity = await loadPromotionPopularity([...companiesById.keys()]).catch(() => new Map<string, number>())
  for (const promotion of promotions) {
    promotion.popularity = Math.round(popularity.get(promotion.id) ?? 0)
  }
  promotions.sort((left, right) => left.companyName.localeCompare(right.companyName, 'es'))
  return promotions
}

router.get('/', async (_req: Request, res: Response) => {
  try {
    const promotions = await loadActivePromotionPayloads()
    allowPublicCache(res, 60)
    res.json({ promotions })
  } catch (error) {
    console.error('Public promotions error:', error)
    res.status(500).json({ error: 'No se pudieron cargar las promociones.' })
  }
})

router.get('/:slug', async (req: Request, res: Response) => {
  try {
    const slug = String(req.params.slug ?? '').trim().toLowerCase()
    if (!slug) {
      res.status(400).json({ error: 'Slug inválido.' })
      return
    }

    const companiesSnapshot = await adminDb.collection('companies')
      .where('slug', '==', slug)
      .limit(1)
      .get()

    if (companiesSnapshot.empty || companiesSnapshot.docs[0].data()?.deactivated === true) {
      allowPublicCache(res, 60)
      res.json({ promotions: [] })
      return
    }

    const promotions = await loadPromotionsForCompany(companiesSnapshot.docs[0])
    allowPublicCache(res, 60)
    res.json({ promotions })
  } catch (error) {
    console.error('Public promotions by slug error:', error)
    res.status(500).json({ error: 'No se pudieron cargar las promociones.' })
  }
})

export default router
