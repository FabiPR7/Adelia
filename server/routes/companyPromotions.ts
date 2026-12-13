import { Router, type Request, type Response } from 'express'
import { FieldValue, Timestamp } from 'firebase-admin/firestore'
import { adminDb } from '../firebase-admin.ts'
import { ensureCompanyOwner } from '../auth/verifyRequest.ts'
import { mapPromotion, serializePromotion } from '../../src/utils/promotionSerialize.ts'
import { buildPromotionProductRefs } from '../../src/utils/promotionOffer.ts'
import { validatePromotionInput } from '../../src/types/company.ts'
import { parseStoredPlanId, planAllowsPromoType, planMaxPromosOfType } from '../company/planLimits.ts'
import type { MenuNode, PromotionInput, PromotionOfferConfig, PromotionOfferKind } from '../../src/types/company.ts'
import { isValidMediaUrl } from '../../src/utils/companyValidation.ts'

// Promociones del local desde el panel. El servidor comprueba que eres el dueño,
// valida con las MISMAS reglas que el panel y saca los productos de la carta del
// propio local (no se fía de lo que mande el navegador).

const router = Router()
type Params = Record<string, string>

const MAX_PROMOTIONS = 80
const idOk = (value: unknown): value is string => typeof value === 'string' && /^[A-Za-z0-9_-]{1,80}$/.test(value)
const promotions = (companyId: string) => adminDb.collection('companies').doc(companyId).collection('promotions')

/**
 * Solo los productos elegidos (máximo 60), leídos uno a uno: antes se leía la carta
 * entera (hasta 2.000 productos) cada vez que se guardaba una promoción.
 */
async function loadMenuProducts(companyId: string, productIds: string[]): Promise<MenuNode[]> {
  if (productIds.length === 0) return []
  const nodes = adminDb.collection('companies').doc(companyId).collection('menuNodes')
  const snaps = await adminDb.getAll(...productIds.map((id) => nodes.doc(id)))
  return snaps
    .filter((snap) => snap.exists && snap.data()?.nodeType === 'product')
    .map((snap) => {
      const data = snap.data()!
      return {
        id: snap.id,
        name: String(data.name ?? ''),
        photoUrl: String(data.photoUrl ?? ''),
      } as unknown as MenuNode
    })
}

const stripTags = (input: string) => input.replace(/<[^>]*>/g, '').replace(/[<>]/g, '').trim()

const OFFER_KINDS: PromotionOfferKind[] = ['bundle', 'discount', 'fixed_price', 'second_unit', 'free_item', 'custom']

/** Número entero o null (los decimales y los textos no cuentan). */
function wholeOrNull(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? Math.round(value) : null
}

/**
 * La oferta, campo a campo: antes se guardaba tal cual llegaba del navegador
 * (con cualquier campo extra y una etiqueta de cualquier largo).
 */
function parseOffer(value: unknown): PromotionOfferConfig {
  const row = (value && typeof value === 'object' ? value : {}) as Record<string, unknown>
  const kind = OFFER_KINDS.includes(row.kind as PromotionOfferKind) ? row.kind as PromotionOfferKind : 'custom'
  return {
    kind,
    bundleGet: wholeOrNull(row.bundleGet),
    bundlePay: wholeOrNull(row.bundlePay),
    discountPercent: wholeOrNull(row.discountPercent),
    fixedPriceCents: wholeOrNull(row.fixedPriceCents),
    customLabel: typeof row.customLabel === 'string' ? stripTags(row.customLabel).slice(0, 60) : '',
  }
}

function parseInput(body: unknown): PromotionInput | null {
  if (!body || typeof body !== 'object') return null
  const row = body as Partial<PromotionInput>
  if (row.type !== 'reservation_ladder' && row.type !== 'time_limited' && row.type !== 'attendance' && row.type !== 'standard') return null
  const numOrNull = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) ? value : null)
  return {
    type: row.type,
    title: typeof row.title === 'string' ? stripTags(row.title).slice(0, 120) : '',
    description: typeof row.description === 'string' ? stripTags(row.description).slice(0, 1500) : '',
    photoUrl: typeof row.photoUrl === 'string' ? row.photoUrl.trim().slice(0, 600) : '',
    offer: parseOffer(row.offer),
    productIds: Array.isArray(row.productIds) ? row.productIds.filter(idOk).slice(0, 60) : [],
    active: row.active === true,
    requiresReservation: row.requiresReservation === true,
    requiredReservations: numOrNull(row.requiredReservations),
    minimumSpendEnabled: row.minimumSpendEnabled === true,
    // Céntimos: se redondea (0,1 + 0,2 en el navegador daba 30,000000004).
    minimumSpendCents: numOrNull(row.minimumSpendCents) === null ? null : Math.round(row.minimumSpendCents as number),
    activeFromTime: typeof row.activeFromTime === 'string' ? row.activeFromTime.slice(0, 5) : '',
    activeToTime: typeof row.activeToTime === 'string' ? row.activeToTime.slice(0, 5) : '',
    maxRedemptions: numOrNull(row.maxRedemptions),
    arrivalWindowMinutes: numOrNull(row.arrivalWindowMinutes),
    maxClaimsPerCustomer: numOrNull(row.maxClaimsPerCustomer),
    claimWindowEnabled: row.claimWindowEnabled === true,
  }
}

/**
 * Lo que permite el plan del local (tipos de promo y cuántas de cada tipo). El
 * panel ya lo avisa; aquí es la regla, para que no se pueda saltar llamando a la API.
 *  - Crear: no pasar del máximo de ese tipo (contando activas y pausadas, como el panel).
 *  - Activar: que su tipo entre en el plan y no pasar del máximo de activas de ese tipo.
 */
async function planError(
  companyId: string,
  type: string,
  existing: Array<{ id: string; type: string; active: boolean }>,
  check: { creating?: boolean; activatingId?: string | null },
): Promise<string | null> {
  const companySnap = await adminDb.collection('companies').doc(companyId).get()
  const planId = parseStoredPlanId(companySnap.data()?.planId)
  if (!planAllowsPromoType(planId, type)) return 'Este tipo de promoción no está incluido en tu plan.'
  const max = planMaxPromosOfType(planId, type)
  if (max == null) return null
  if (check.creating && existing.filter((item) => item.type === type).length >= max) {
    return `Tu plan permite ${max} ${max === 1 ? 'promoción' : 'promociones'} de este tipo. Mejora tu plan o borra alguna.`
  }
  if (check.activatingId) {
    const activeOfType = existing.filter((item) => item.type === type && item.active && item.id !== check.activatingId).length
    if (activeOfType >= max) {
      return `Tu plan permite ${max} ${max === 1 ? 'promoción activa' : 'promociones activas'} de este tipo. Pausa otra o mejora tu plan.`
    }
  }
  return null
}

async function validate(companyId: string, input: PromotionInput, editingId: string | null): Promise<string | null> {
  // Foto propia: solo de nuestro almacén de imágenes (como el logo y las fotos del local).
  if (input.photoUrl && !isValidMediaUrl(input.photoUrl)) {
    return 'La foto tiene que subirse desde el panel.'
  }
  const snap = await promotions(companyId).limit(MAX_PROMOTIONS + 1).get()
  if (!editingId && snap.size >= MAX_PROMOTIONS) return 'Has llegado al máximo de promociones.'
  const existing = snap.docs.map((item) => mapPromotion(item.id, companyId, item.data() as Record<string, unknown>))
  const ruleError = validatePromotionInput(input, existing, editingId)
  if (ruleError) return ruleError
  const previous = editingId ? existing.find((item) => item.id === editingId) : null
  // No se pueden dejar menos plazas de las ya usadas (quedaba agotada sin querer).
  if (previous && input.maxRedemptions != null && input.maxRedemptions < previous.currentRedemptions) {
    return `Ya se han usado ${previous.currentRedemptions} plazas: pon ${previous.currentRedemptions} o más.`
  }
  return planError(companyId, input.type, existing, {
    creating: !editingId,
    // Al editar solo cuenta si queda activa y antes no lo estaba o cambia de tipo.
    activatingId: input.active && (!previous || !previous.active || previous.type !== input.type)
      ? (editingId ?? '__nueva__')
      : null,
  })
}

router.post('/:companyId/promotions', async (req: Request<Params>, res: Response) => {
  try {
    const { companyId } = req.params
    if (!(await ensureCompanyOwner(req, res, companyId))) return
    const input = parseInput(req.body)
    if (!input) {
      res.status(400).json({ error: 'Promoción no válida.' })
      return
    }
    const error = await validate(companyId, input, null)
    if (error) {
      res.status(400).json({ error })
      return
    }
    const productRefs = buildPromotionProductRefs(input.productIds, await loadMenuProducts(companyId, input.productIds))
    const ref = await promotions(companyId).add({
      ...serializePromotion(companyId, input, productRefs),
      currentRedemptions: 0,
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    })
    res.status(201).json({ id: ref.id })
  } catch (error) {
    console.error('Company promotion create error:', error)
    res.status(500).json({ error: 'No se pudo crear la promoción.' })
  }
})

router.put('/:companyId/promotions/:promotionId', async (req: Request<Params>, res: Response) => {
  try {
    const { companyId, promotionId } = req.params
    if (!(await ensureCompanyOwner(req, res, companyId))) return
    const input = parseInput(req.body)
    if (!input || !idOk(promotionId)) {
      res.status(400).json({ error: 'Promoción no válida.' })
      return
    }
    const ref = promotions(companyId).doc(promotionId)
    if (!(await ref.get()).exists) {
      res.status(404).json({ error: 'Promoción no encontrada.' })
      return
    }
    const error = await validate(companyId, input, promotionId)
    if (error) {
      res.status(400).json({ error })
      return
    }
    const productRefs = buildPromotionProductRefs(input.productIds, await loadMenuProducts(companyId, input.productIds))
    await ref.update({ ...serializePromotion(companyId, input, productRefs), updatedAt: FieldValue.serverTimestamp() })
    res.json({ ok: true })
  } catch (error) {
    console.error('Company promotion update error:', error)
    res.status(500).json({ error: 'No se pudo guardar la promoción.' })
  }
})

router.patch('/:companyId/promotions/:promotionId/active', async (req: Request<Params>, res: Response) => {
  try {
    const { companyId, promotionId } = req.params
    if (!(await ensureCompanyOwner(req, res, companyId))) return
    const { active } = req.body as { active?: unknown }
    if (!idOk(promotionId) || typeof active !== 'boolean') {
      res.status(400).json({ error: 'Datos no válidos.' })
      return
    }
    if (active) {
      const snap = await promotions(companyId).limit(MAX_PROMOTIONS + 1).get()
      const existing = snap.docs.map((item) => mapPromotion(item.id, companyId, item.data() as Record<string, unknown>))
      const target = existing.find((item) => item.id === promotionId)
      if (!target) {
        res.status(404).json({ error: 'Promoción no encontrada.' })
        return
      }
      const error = await planError(companyId, target.type, existing, { activatingId: promotionId })
      if (error) {
        res.status(403).json({ error })
        return
      }
    } else if (!(await promotions(companyId).doc(promotionId).get()).exists) {
      res.status(404).json({ error: 'Promoción no encontrada.' })
      return
    }
    await promotions(companyId).doc(promotionId).update({ active, updatedAt: FieldValue.serverTimestamp() })
    res.json({ ok: true })
  } catch (error) {
    console.error('Company promotion active error:', error)
    res.status(500).json({ error: 'No se pudo cambiar la promoción.' })
  }
})

router.delete('/:companyId/promotions/:promotionId', async (req: Request<Params>, res: Response) => {
  try {
    const { companyId, promotionId } = req.params
    if (!(await ensureCompanyOwner(req, res, companyId))) return
    if (!idOk(promotionId)) {
      res.status(400).json({ error: 'Promoción no válida.' })
      return
    }
    // Con reservas por venir hechas con esta promo, no se borra: esos clientes
    // perderían su premio al llegar. Se puede pausar (nadie más la coge).
    const upcoming = await adminDb.collection('reservations')
      .where('companyId', '==', companyId)
      .where('startTime', '>=', Timestamp.now())
      .limit(2000)
      .get()
    const linked = upcoming.docs.filter((item) => {
      const data = item.data()
      return data.promotionId === promotionId && data.status !== 'cancelled'
    }).length
    if (linked > 0) {
      res.status(409).json({
        error: `Hay ${linked} ${linked === 1 ? 'reserva por venir hecha' : 'reservas por venir hechas'} con esta promoción. Páusala para que nadie más la coja y bórrala cuando hayan pasado.`,
      })
      return
    }
    await promotions(companyId).doc(promotionId).delete()
    res.json({ ok: true })
  } catch (error) {
    console.error('Company promotion delete error:', error)
    res.status(500).json({ error: 'No se pudo borrar la promoción.' })
  }
})

export default router
