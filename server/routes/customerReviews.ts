import { Router, type Request, type Response } from 'express'
import { FieldValue } from 'firebase-admin/firestore'
import { verifyCustomerUid } from '../auth/verifyRequest.ts'
import { adminDb } from '../firebase-admin.ts'
import { readGamificationFromDocs, userGamificationRef, writeGamification } from '../data/userGamification.ts'
import { applyReviewBoostIfOwned, numberRecord } from '../gamification/inventory.ts'
import { REVIEW_BOOST_ITEM_ID } from '../gamification/inventoryItems.ts'
import { notifyCompanyReviewScoreChange } from '../notifications/companyNotifications.ts'
import { syncCompanyGamificationDoc } from '../gamification/syncCompany.ts'
import { isShowcaseCompany, isUnclaimedCompany, SHOWCASE_BLOCKED } from '../company/unclaimedListing.ts'

const router = Router()

/** Quita las marcas de platos y premios ([[p|…|Nombre]], [[r|…|Nombre]]) y deja solo el nombre. */
export function reviewExcerpt(comment: string): string {
  return comment
    .replace(/\[\[[pr]\|(?:[^|\]]*\|)*([^|\]]*)\]\]/g, '$1')
    .replace(/\[\[[^\]]*$/, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 180)
}
const PRODUCT_TAG = /\[\[p\|([^|]+)\|([^|]+)\|([^\]]+)\]\]/g
const PROMOTION_TAG = /\[\[r\|([^|]+)\|([^\]]+)\]\]/g

function extractTagsFromComment(comment: string) {
  const taggedProducts = [...comment.matchAll(PRODUCT_TAG)].map((match) => ({
    boardId: match[1],
    nodeId: match[2],
    name: match[3],
  }))
  const taggedPromotions = [...comment.matchAll(PROMOTION_TAG)].map((match) => ({
    promotionId: match[1],
    name: match[2],
  }))
  return { taggedProducts, taggedPromotions }
}

function ratingValue(value: unknown): number {
  const rating = Math.round(Number(value))
  if (!Number.isFinite(rating) || rating < 1 || rating > 5) {
    throw new Error('Selecciona una puntuación entre 1 y 5 Adelinas.')
  }
  return rating
}

const CLOUDINARY_CLOUD_NAME = (process.env.VITE_CLOUDINARY_CLOUD_NAME ?? '').trim().toLowerCase()

function isAllowedCloudinaryUrl(parsed: URL): boolean {
  if (parsed.protocol !== 'https:') return false
  const host = parsed.hostname.toLowerCase()
  if (host !== 'res.cloudinary.com' && !host.endsWith('.cloudinary.com')) return false
  // Si conocemos nuestro cloud, exigimos que la ruta empiece por él: así no se
  // pueden incrustar archivos alojados en otra cuenta de Cloudinary.
  if (CLOUDINARY_CLOUD_NAME) {
    const firstSegment = parsed.pathname.split('/').filter(Boolean)[0]?.toLowerCase() ?? ''
    return firstSegment === CLOUDINARY_CLOUD_NAME
  }
  return true
}

function mediaItems(value: unknown): Array<{ url: string; type: 'image' | 'video' }> {
  if (!Array.isArray(value)) return []
  return value.slice(0, 5).flatMap((item) => {
    if (!item || typeof item !== 'object') return []
    const record = item as Record<string, unknown>
    const url = typeof record.url === 'string' ? record.url.trim() : ''
    const type = record.type === 'video' ? 'video' : record.type === 'image' ? 'image' : null
    if (!url || !type) return []
    try {
      const parsed = new URL(url)
      return isAllowedCloudinaryUrl(parsed) ? [{ url: parsed.toString(), type }] : []
    } catch {
      return []
    }
  })
}

/**
 * Defensa en profundidad: el frontend actual pinta la reseña como texto (React
 * escapa), pero el comentario también acaba en notificaciones y podría acabar en
 * un correo HTML. Quitamos etiquetas y neutralizamos `<`/`>` sueltos antes de
 * guardar. La sintaxis de menciones `[[p|...]]` / `[[r|...]]` usa corchetes, no
 * ángulos, así que no se ve afectada.
 */
function stripHtmlFromComment(value: string): string {
  return value
    .replace(/<[^>]*>/g, '')
    .replace(/[<>]/g, '')
    .trim()
}

function reviewInput(body: unknown) {
  const data = body && typeof body === 'object' ? body as Record<string, unknown> : {}
  const companyId = String(data.companyId ?? '').trim()
  const reservationId = String(data.reservationId ?? '').trim()
  const comment = stripHtmlFromComment(String(data.comment ?? '').trim()).slice(0, 2000)
  const rating = ratingValue(data.rating)
  const media = mediaItems(data.mediaItems)
  if (!companyId || comment.length < 10) {
    throw new Error('Completa los datos de la reseña y escribe al menos 10 caracteres.')
  }
  const hasPhoto = media.some((item) => item.type === 'image')
  const tags = extractTagsFromComment(comment)
  return {
    companyId,
    reservationId,
    comment,
    rating,
    mediaItems: media,
    hasPhoto,
    adelinasEarned: rating + (hasPhoto ? 2 : 0),
    taggedProducts: tags.taggedProducts,
    taggedPromotions: tags.taggedPromotions,
  }
}

function count(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0
}

async function assertReservationOwnership(
  reservationId: string,
  companyId: string,
  uid: string,
  email: string,
) {
  const snap = await adminDb.collection('reservations').doc(reservationId).get()
  const data = snap.data()
  const ownedByUid = typeof data?.customerUid === 'string' && data.customerUid === uid
  const ownedByUnlinkedEmail = !data?.customerUid
    && email !== ''
    && String(data?.clientEmail ?? '').trim().toLowerCase() === email
  if (
    !snap.exists
    || data?.companyId !== companyId
    || (!ownedByUid && !ownedByUnlinkedEmail)
    || data?.status !== 'confirmed'
  ) {
    throw new Error('Solo puedes reseñar una reserva confirmada que pertenezca a tu cuenta.')
  }
}

export const REVIEW_PROOF_REQUIRED_MESSAGE =
  'Para escribir una reseña tienes que haber ido al local: con una reserva que ya haya pasado o registrando un consumo.'

/** Reserva a la que fuiste: confirmada o completada, ya pasada y sin «no se presentó». */
function reservationWasAttended(data: FirebaseFirestore.DocumentData | undefined, companyId: string, now = Date.now()): boolean {
  if (!data || data.companyId !== companyId) return false
  if (data.status !== 'confirmed' && data.status !== 'completed') return false
  if (data.noShow === true) return false
  const start = data.startTime?.toDate?.() as Date | undefined
  return Boolean(start && start.getTime() <= now)
}

/**
 * Prueba de que estuviste en el local para poder reseñarlo: una reserva a la que
 * fuiste o un consumo validado. Lo busca el servidor (no se fía de la web ni de la app).
 * Devuelve el id que queda guardado en la reseña («consumo:…» si es un consumo).
 */
export async function findReviewProof(
  companyId: string,
  customer: { uid: string; email: string; emailVerified: boolean },
): Promise<string | null> {
  const reservations = adminDb.collection('reservations')
  const fields = ['companyId', 'status', 'noShow', 'startTime'] as const
  const [byUid, byEmail] = await Promise.all([
    reservations.where('customerUid', '==', customer.uid).where('companyId', '==', companyId).select(...fields).limit(40).get(),
    customer.emailVerified && customer.email
      ? reservations.where('clientEmail', '==', customer.email).where('companyId', '==', companyId).select(...fields).limit(40).get()
      : Promise.resolve(null),
  ])
  const attended = [...byUid.docs, ...(byEmail?.docs ?? [])].find((doc) => reservationWasAttended(doc.data(), companyId))
  if (attended) return attended.id
  const consumption = await adminDb
    .collection('companies').doc(companyId)
    .collection('verifiedConsumptions')
    .where('customerUid', '==', customer.uid)
    .select()
    .limit(1)
    .get()
  return consumption.empty ? null : `consumo:${consumption.docs[0].id}`
}

/** ¿Puedes reseñar este local? (para enseñar el botón o el aviso en la ficha). */
router.get('/eligibility/:companyId', async (req: Request, res: Response) => {
  try {
    const customer = await verifyCustomerUid(req)
    const companyId = String(req.params.companyId ?? '').trim()
    if (!/^[A-Za-z0-9_-]{1,128}$/.test(companyId)) {
      res.status(400).json({ error: 'Restaurante no válido.' })
      return
    }
    const [reviewSnap, proof] = await Promise.all([
      adminDb.collection('companies').doc(companyId).collection('reviews').doc(customer.uid).get(),
      findReviewProof(companyId, customer),
    ])
    res.setHeader('Cache-Control', 'private, no-store')
    // Tu reseña (si la hay) para enseñarla arriba como «Tu reseña» y poder editarla.
    const review = reviewSnap.data()
    res.json({
      // Con reseña ya escrita siempre puedes editarla.
      canReview: proof != null || reviewSnap.exists,
      hasReview: reviewSnap.exists,
      proofId: proof,
      message: proof || reviewSnap.exists ? null : REVIEW_PROOF_REQUIRED_MESSAGE,
      review: review
        ? {
            rating: typeof review.rating === 'number' ? review.rating : 0,
            comment: typeof review.comment === 'string' ? review.comment : '',
            mediaItems: Array.isArray(review.mediaItems) ? review.mediaItems : [],
            taggedProducts: Array.isArray(review.taggedProducts) ? review.taggedProducts : [],
            taggedPromotions: Array.isArray(review.taggedPromotions) ? review.taggedPromotions : [],
            reservationId: typeof review.reservationId === 'string' ? review.reservationId : '',
            createdAt: review.createdAt?.toDate?.()?.toISOString?.() ?? null,
            updatedAt: review.updatedAt?.toDate?.()?.toISOString?.() ?? null,
          }
        : null,
    })
  } catch (error) {
    const message = error instanceof Error ? error.message : ''
    res.status(/cliente|sesión|autoriz/i.test(message) ? 401 : 500).json({ error: message || 'No se pudo comprobar.' })
  }
})

router.post('/', async (req: Request, res: Response) => {
  try {
    const customer = await verifyCustomerUid(req)
    const parsed = reviewInput(req.body)
    // Con reserva concreta (desde «Mis reservas») tiene que ser una a la que fuiste;
    // sin ella (desde la ficha) el servidor busca la prueba: reserva asistida o consumo.
    let proofId: string | null = null
    if (parsed.reservationId) {
      const snap = await adminDb.collection('reservations').doc(parsed.reservationId).get()
      const data = snap.data()
      const email = customer.emailVerified ? customer.email : ''
      const owned = (typeof data?.customerUid === 'string' && data.customerUid === customer.uid)
        || (!data?.customerUid && email !== '' && String(data?.clientEmail ?? '').trim().toLowerCase() === email)
      proofId = snap.exists && owned && reservationWasAttended(data, parsed.companyId) ? snap.id : null
    }
    proofId = proofId ?? await findReviewProof(parsed.companyId, customer)
    if (!proofId) throw new Error(`Solo puedes reseñar locales donde has estado. ${REVIEW_PROOF_REQUIRED_MESSAGE}`)
    const input = { ...parsed, reservationId: proofId }

    const companyRef = adminDb.collection('companies').doc(input.companyId)
    const reviewRef = companyRef.collection('reviews').doc(customer.uid)
    const userRef = adminDb.collection('users').doc(customer.uid)
    const statsRef = userGamificationRef(customer.uid)
    const reviewIndexRef = adminDb.collection('reviewIndex').doc(`${input.companyId}_${customer.uid}`)

    const written = await adminDb.runTransaction(async (transaction) => {
      const [companySnap, reviewSnap, userSnap, statsSnap] = await Promise.all([
        transaction.get(companyRef),
        transaction.get(reviewRef),
        transaction.get(userRef),
        transaction.get(statsRef),
      ])
      if (!companySnap.exists) throw new Error('Restaurante no encontrado.')
      if (reviewSnap.exists) throw new Error('Ya tienes una reseña en este restaurante.')
      // El dueño no puede reseñar su propio local.
      if (companySnap.data()?.ownerUid === customer.uid) throw new Error('No puedes reseñar tu propio restaurante.')
      if (isUnclaimedCompany(companySnap.data())) throw new Error('Este local aún no está en Adelia: no se puede reseñar.')
      if (isShowcaseCompany(companySnap.data())) throw new Error(SHOWCASE_BLOCKED)

      const company = companySnap.data()!
      const user = userSnap.data()!
      const gamification = readGamificationFromDocs(statsSnap.data(), user)
      const boosted = applyReviewBoostIfOwned(gamification, REVIEW_BOOST_ITEM_ID)
      const reviewedCompanies = Array.isArray(boosted.state.reviewedCompanyIds)
        ? boosted.state.reviewedCompanyIds as string[]
        : []
      const reviewedReservations = Array.isArray(boosted.state.reviewedReservationIds)
        ? boosted.state.reviewedReservationIds as string[]
        : []

      transaction.create(reviewRef, {
        ...input,
        customerUid: customer.uid,
        customerName: String(user.displayName ?? 'Cliente'),
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      })
      transaction.update(companyRef, {
        reviewCount: count(company.reviewCount) + 1,
        reviewRatingSum: count(company.reviewRatingSum) + input.rating,
        reviewAdelinas: count(company.reviewAdelinas) + input.adelinasEarned,
      })
      const nextXp = count(boosted.state.xp) + boosted.xpGained
      const nextAdelinas = count(boosted.state.adelinas) + boosted.adelinasGained
      writeGamification(transaction, customer.uid, {
        ...boosted.state,
        xp: nextXp,
        adelinas: nextAdelinas,
        reviewsCount: count(boosted.state.reviewsCount) + 1,
        reviewsWithPhotoCount: count(boosted.state.reviewsWithPhotoCount) + (input.hasPhoto ? 1 : 0),
        textReviewsCount: count(boosted.state.textReviewsCount) + (input.hasPhoto ? 0 : 1),
        reviewedCompanyIds: reviewedCompanies.includes(input.companyId)
          ? reviewedCompanies
          : [...reviewedCompanies, input.companyId],
        reviewedReservationIds: reviewedReservations.includes(input.reservationId)
          ? reviewedReservations
          : [...reviewedReservations, input.reservationId],
      })
      transaction.set(reviewIndexRef, {
        companyId: input.companyId,
        companyName: String(company.name ?? 'Restaurante'),
        companySlug: String(company.slug ?? ''),
        customerUid: customer.uid,
        reservationId: input.reservationId,
        rating: input.rating,
        hasPhoto: input.hasPhoto,
        commentExcerpt: reviewExcerpt(input.comment),
        createdAt: FieldValue.serverTimestamp(),
      })
      return {
        inventory: numberRecord(boosted.state.inventory),
        xp: nextXp,
        adelinas: nextAdelinas,
        customerName: String(user.displayName ?? 'Cliente'),
        previous: {
          reviewCount: count(company.reviewCount),
          reviewRatingSum: count(company.reviewRatingSum),
          reviewAdelinas: count(company.reviewAdelinas),
        },
        next: {
          reviewCount: count(company.reviewCount) + 1,
          reviewRatingSum: count(company.reviewRatingSum) + input.rating,
          reviewAdelinas: count(company.reviewAdelinas) + input.adelinasEarned,
        },
      }
    })

    void notifyCompanyReviewScoreChange({
      companyId: input.companyId,
      kind: 'created',
      customerName: written.customerName,
      rating: input.rating,
      previous: written.previous,
      next: written.next,
    }).catch(() => undefined)
    void syncCompanyGamificationDoc(input.companyId, { fresh: true }).catch(() => undefined)

    res.status(201).json({
      success: true,
      inventory: written.inventory,
      xp: written.xp,
      adelinas: written.adelinas,
    })
  } catch (error) {
    const message = error instanceof Error ? error.message : 'No se pudo guardar la reseña.'
    const status = message.includes('cliente') ? 401 : message.includes('Solo puedes') ? 403 : 400
    res.status(status).json({ error: message })
  }
})

router.get('/', async (req: Request, res: Response) => {
  try {
    const customer = await verifyCustomerUid(req)
    let snapshot
    try {
      snapshot = await adminDb
        .collection('reviewIndex')
        .where('customerUid', '==', customer.uid)
        .orderBy('createdAt', 'desc')
        .limit(50)
        .get()
    } catch {
      snapshot = await adminDb
        .collection('reviewIndex')
        .where('customerUid', '==', customer.uid)
        .limit(50)
        .get()
    }

    res.json({
      reviews: snapshot.docs.map((item) => {
        const data = item.data()
        return {
          id: item.id,
          companyId: String(data.companyId ?? ''),
          companyName: String(data.companyName ?? 'Restaurante'),
          companySlug: String(data.companySlug ?? ''),
          rating: typeof data.rating === 'number' ? data.rating : 0,
          hasPhoto: data.hasPhoto === true,
          commentExcerpt: String(data.commentExcerpt ?? ''),
          createdAt: data.createdAt?.toDate?.()?.toISOString?.() ?? new Date().toISOString(),
        }
      }),
    })
  } catch (error) {
    const message = error instanceof Error ? error.message : 'No se pudieron cargar las reseñas.'
    res.status(message.includes('cliente') ? 401 : 500).json({ error: message })
  }
})

router.put('/:companyId', async (req: Request, res: Response) => {
  try {
    const customer = await verifyCustomerUid(req)
    const parsed = reviewInput({ ...req.body, companyId: req.params.companyId })
    let input = parsed
    if (parsed.reservationId) {
      await assertReservationOwnership(
        parsed.reservationId,
        parsed.companyId,
        customer.uid,
        // Una reserva hecha sin cuenta solo cuenta si ha verificado ese correo.
        customer.emailVerified ? customer.email : '',
      )
    } else {
      // Editar desde la ficha: se mantiene la prueba con la que se escribió.
      const current = await adminDb.collection('companies').doc(parsed.companyId).collection('reviews').doc(customer.uid).get()
      const storedProof = String(current.data()?.reservationId ?? '')
      const proofId = storedProof || await findReviewProof(parsed.companyId, customer)
      if (!current.exists || !proofId) throw new Error(`Solo puedes reseñar locales donde has estado. ${REVIEW_PROOF_REQUIRED_MESSAGE}`)
      input = { ...parsed, reservationId: proofId }
    }
    const companyRef = adminDb.collection('companies').doc(input.companyId)
    const reviewRef = companyRef.collection('reviews').doc(customer.uid)
    const userRef = adminDb.collection('users').doc(customer.uid)
    const statsRef = userGamificationRef(customer.uid)
    const reviewIndexRef = adminDb.collection('reviewIndex').doc(`${input.companyId}_${customer.uid}`)

    const scoreChange = await adminDb.runTransaction(async (transaction) => {
      const [companySnap, reviewSnap, userSnap, statsSnap] = await Promise.all([
        transaction.get(companyRef),
        transaction.get(reviewRef),
        transaction.get(userRef),
        transaction.get(statsRef),
      ])
      if (!companySnap.exists || !reviewSnap.exists) {
        throw new Error('No encontramos tu reseña para editar.')
      }
      const company = companySnap.data()!
      const previous = reviewSnap.data()!
      const gamification = readGamificationFromDocs(statsSnap.data(), userSnap.data())
      const photoDelta = Number(input.hasPhoto) - Number(previous.hasPhoto === true)
      const previousScore = {
        reviewCount: count(company.reviewCount),
        reviewRatingSum: count(company.reviewRatingSum),
        reviewAdelinas: count(company.reviewAdelinas),
      }
      const nextScore = {
        reviewCount: previousScore.reviewCount,
        reviewRatingSum: Math.max(0, previousScore.reviewRatingSum - count(previous.rating) + input.rating),
        reviewAdelinas: Math.max(0, previousScore.reviewAdelinas - count(previous.adelinasEarned) + input.adelinasEarned),
      }
      transaction.update(reviewRef, {
        reservationId: input.reservationId,
        rating: input.rating,
        comment: input.comment,
        mediaItems: input.mediaItems,
        hasPhoto: input.hasPhoto,
        adelinasEarned: input.adelinasEarned,
        taggedProducts: input.taggedProducts,
        taggedPromotions: input.taggedPromotions,
        updatedAt: FieldValue.serverTimestamp(),
      })
      transaction.update(companyRef, {
        reviewRatingSum: Math.max(
          0,
          count(company.reviewRatingSum) - count(previous.rating) + input.rating,
        ),
        reviewAdelinas: Math.max(
          0,
          count(company.reviewAdelinas) - count(previous.adelinasEarned) + input.adelinasEarned,
        ),
      })
      if (photoDelta !== 0) {
        writeGamification(transaction, customer.uid, {
          ...gamification,
          reviewsWithPhotoCount: Math.max(0, count(gamification.reviewsWithPhotoCount) + photoDelta),
          textReviewsCount: Math.max(0, count(gamification.textReviewsCount) - photoDelta),
        })
      }
      transaction.set(reviewIndexRef, {
        companyId: input.companyId,
        companyName: String(company.name ?? 'Restaurante'),
        companySlug: String(company.slug ?? ''),
        customerUid: customer.uid,
        reservationId: input.reservationId,
        rating: input.rating,
        hasPhoto: input.hasPhoto,
        commentExcerpt: reviewExcerpt(input.comment),
        createdAt: previous.createdAt ?? FieldValue.serverTimestamp(),
      }, { merge: true })
      return { previousScore, nextScore, rating: input.rating }
    })
    void notifyCompanyReviewScoreChange({
      companyId: input.companyId,
      kind: 'updated',
      customerName: 'Un comensal',
      rating: scoreChange.rating,
      previous: scoreChange.previousScore,
      next: scoreChange.nextScore,
    }).catch(() => undefined)
    void syncCompanyGamificationDoc(input.companyId, { fresh: true }).catch(() => undefined)
    res.json({ success: true })
  } catch (error) {
    const message = error instanceof Error ? error.message : 'No se pudo editar la reseña.'
    res.status(message.includes('cliente') ? 401 : 400).json({ error: message })
  }
})

router.delete('/:companyId', async (req: Request, res: Response) => {
  try {
    const customer = await verifyCustomerUid(req)
    const companyId = String(req.params.companyId ?? '').trim()
    const companyRef = adminDb.collection('companies').doc(companyId)
    const reviewRef = companyRef.collection('reviews').doc(customer.uid)
    const userRef = adminDb.collection('users').doc(customer.uid)
    const statsRef = userGamificationRef(customer.uid)

    const scoreChange = await adminDb.runTransaction(async (transaction) => {
      const [companySnap, reviewSnap, userSnap, statsSnap] = await Promise.all([
        transaction.get(companyRef),
        transaction.get(reviewRef),
        transaction.get(userRef),
        transaction.get(statsRef),
      ])
      if (!companySnap.exists || !reviewSnap.exists) {
        throw new Error('No encontramos tu reseña para eliminar.')
      }
      const company = companySnap.data()!
      const review = reviewSnap.data()!
      const gamification = readGamificationFromDocs(statsSnap.data(), userSnap.data())
      const reviewedCompanies = Array.isArray(gamification.reviewedCompanyIds)
        ? gamification.reviewedCompanyIds as string[]
        : []
      const reviewedReservations = Array.isArray(gamification.reviewedReservationIds)
        ? gamification.reviewedReservationIds as string[]
        : []
      const proofId = typeof review.reservationId === 'string' ? review.reservationId : ''

      const previousScore = {
        reviewCount: count(company.reviewCount),
        reviewRatingSum: count(company.reviewRatingSum),
        reviewAdelinas: count(company.reviewAdelinas),
      }
      const nextScore = {
        reviewCount: Math.max(0, previousScore.reviewCount - 1),
        reviewRatingSum: Math.max(0, previousScore.reviewRatingSum - count(review.rating)),
        reviewAdelinas: Math.max(0, previousScore.reviewAdelinas - count(review.adelinasEarned)),
      }

      transaction.delete(reviewRef)
      transaction.delete(adminDb.collection('reviewIndex').doc(`${companyId}_${customer.uid}`))
      transaction.update(companyRef, {
        reviewCount: nextScore.reviewCount,
        reviewRatingSum: nextScore.reviewRatingSum,
        reviewAdelinas: nextScore.reviewAdelinas,
      })
      writeGamification(transaction, customer.uid, {
        ...gamification,
        reviewsCount: Math.max(0, count(gamification.reviewsCount) - 1),
        reviewsWithPhotoCount: Math.max(
          0,
          count(gamification.reviewsWithPhotoCount) - (review.hasPhoto === true ? 1 : 0),
        ),
        textReviewsCount: Math.max(
          0,
          count(gamification.textReviewsCount) - (review.hasPhoto === true ? 0 : 1),
        ),
        reviewedCompanyIds: reviewedCompanies.filter((id) => id !== companyId),
        reviewedReservationIds: reviewedReservations.filter((id) => id !== proofId),
        helpfulReviewVotes: Math.max(0, count(gamification.helpfulReviewVotes) - count(review.helpfulCount)),
      })
      return {
        previousScore,
        nextScore,
        rating: count(review.rating),
      }
    })
    void notifyCompanyReviewScoreChange({
      companyId,
      kind: 'deleted',
      customerName: 'Un comensal',
      rating: scoreChange.rating,
      previous: scoreChange.previousScore,
      next: scoreChange.nextScore,
    }).catch(() => undefined)
    void syncCompanyGamificationDoc(companyId, { fresh: true }).catch(() => undefined)
    // Los votos «Útil» de la reseña borrada: si no, al escribir otra no se podían volver a dar.
    void adminDb.recursiveDelete(reviewRef.collection('helpfulVotes')).catch(() => undefined)
    res.json({ success: true })
  } catch (error) {
    const message = error instanceof Error ? error.message : 'No se pudo eliminar la reseña.'
    res.status(message.includes('cliente') ? 401 : 400).json({ error: message })
  }
})

/**
 * «Útil»: un cliente marca útil la reseña de otro (una vez, nunca la suya). Suma a
 * la reseña y al contador del autor, que es lo que mide «Guía Michelin de Barrio».
 */
router.post('/:companyId/:reviewId/helpful', async (req: Request, res: Response) => {
  try {
    const customer = await verifyCustomerUid(req)
    const companyId = String(req.params.companyId ?? '').trim()
    const authorUid = String(req.params.reviewId ?? '').trim()
    if (!/^[A-Za-z0-9_-]{1,128}$/.test(companyId) || !/^[A-Za-z0-9_-]{1,128}$/.test(authorUid)) {
      res.status(400).json({ error: 'Reseña no válida.' })
      return
    }
    if (authorUid === customer.uid) {
      res.status(400).json({ error: 'No puedes marcar como útil tu propia reseña.' })
      return
    }
    // Vale el id del local o su dirección (la ficha pública solo conoce la dirección).
    let companyRef = adminDb.collection('companies').doc(companyId)
    if (!(await companyRef.get()).exists) {
      const bySlug = await adminDb.collection('companies').where('slug', '==', companyId.toLowerCase()).limit(1).get()
      if (bySlug.empty) {
        res.status(404).json({ error: 'Restaurante no encontrado.' })
        return
      }
      companyRef = bySlug.docs[0].ref
    }
    const reviewRef = companyRef.collection('reviews').doc(authorUid)
    const voteRef = reviewRef.collection('helpfulVotes').doc(customer.uid)
    const authorRef = adminDb.collection('users').doc(authorUid)
    const authorStatsRef = userGamificationRef(authorUid)

    const helpfulCount = await adminDb.runTransaction(async (transaction) => {
      const [reviewSnap, voteSnap, authorSnap, authorStatsSnap] = await Promise.all([
        transaction.get(reviewRef),
        transaction.get(voteRef),
        transaction.get(authorRef),
        transaction.get(authorStatsRef),
      ])
      if (!reviewSnap.exists) throw new Error('Esa reseña ya no existe.')
      const current = count(reviewSnap.data()?.helpfulCount)
      if (voteSnap.exists) return current
      transaction.create(voteRef, { voterUid: customer.uid, createdAt: FieldValue.serverTimestamp() })
      transaction.update(reviewRef, { helpfulCount: current + 1 })
      if (authorSnap.exists) {
        const stored = readGamificationFromDocs(authorStatsSnap.data(), authorSnap.data())
        writeGamification(transaction, authorUid, {
          ...stored,
          helpfulReviewVotes: count(stored.helpfulReviewVotes) + 1,
        })
      }
      return current + 1
    })
    res.json({ helpfulCount, voted: true })
  } catch (error) {
    const message = error instanceof Error ? error.message : 'No se pudo marcar como útil.'
    res.status(message.includes('cliente') ? 401 : 400).json({ error: message })
  }
})

export default router
