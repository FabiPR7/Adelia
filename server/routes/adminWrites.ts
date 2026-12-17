import { Router, type Request, type Response } from 'express'
import { FieldValue } from 'firebase-admin/firestore'
import { adminDb } from '../firebase-admin.ts'
import { verifySignedInUser } from '../auth/verifyRequest.ts'
import { AUDIT_COLLECTION } from './admin.ts'
import { slugify, slugToAuthEmail } from '../../src/utils/helpers.ts'
import { computeReviewAdelinas } from '../../src/types/review.ts'
import { isCardFrameId } from '../league/cardFrames.ts'
import { giftCardFrame } from '../league/frameCollection.ts'
import { activeFraudBan, liftFraudBan, setFraudBan } from '../trust/fraudSignals.ts'
import { syncCompanyGamificationDoc } from '../gamification/syncCompany.ts'

// Escrituras del panel de administración. Antes el navegador del admin escribía
// directamente en la base de datos; ahora pasa por aquí (ya protegido con verifyAdmin
// al montar /api/admin) y queda apuntado en el registro de acciones del admin.

const router = Router()

/** Documentos que el admin puede cambiar desde los catálogos (nada más). */
const ALLOWED_PATHS: RegExp[] = [
  /^planCatalog\/[A-Za-z0-9_-]{1,40}$/,
  /^appConfig\/(planCapabilities|billing)$/,
  /^inventoryItems\/[A-Za-z0-9_-]{1,80}$/,
  /^gameConfig\/(rewards|penalties|company|adelia)$/,
  /^companyLevelCatalog\/[0-9]{1,3}$/,
  /^companyMissionCatalog\/[A-Za-z0-9_-]{1,80}$/,
  /^levelCatalog\/[0-9]{1,3}$/,
  /^missionCatalog\/[A-Za-z0-9_-]{1,80}$/,
]
const MAX_OPS = 400

interface CatalogOp {
  type: 'set' | 'delete'
  path: string
  data?: Record<string, unknown>
  merge?: boolean
}

async function audit(req: Request, action: string, target: string, detail: Record<string, unknown>) {
  let actorUid = ''
  try {
    actorUid = (await verifySignedInUser(req)).uid
  } catch {
    actorUid = ''
  }
  await adminDb.collection(AUDIT_COLLECTION).add({
    action,
    target,
    detail,
    actorUid,
    createdAt: FieldValue.serverTimestamp(),
  }).catch(() => undefined)
}

/** Guarda catálogos (planes, ítems, juego…) en un solo lote. */
router.post('/catalog/batch', async (req: Request, res: Response) => {
  try {
    const ops = (req.body as { ops?: unknown }).ops
    if (!Array.isArray(ops) || ops.length === 0 || ops.length > MAX_OPS) {
      res.status(400).json({ error: 'Cambios no válidos.' })
      return
    }
    const parsed: CatalogOp[] = []
    for (const raw of ops) {
      const op = (raw ?? {}) as Partial<CatalogOp>
      if ((op.type !== 'set' && op.type !== 'delete') || typeof op.path !== 'string' || !ALLOWED_PATHS.some((re) => re.test(op.path!))) {
        res.status(400).json({ error: `Ruta no permitida: ${String(op.path ?? '')}` })
        return
      }
      if (op.type === 'set' && (!op.data || typeof op.data !== 'object' || Array.isArray(op.data))) {
        res.status(400).json({ error: 'Datos no válidos.' })
        return
      }
      parsed.push({ type: op.type, path: op.path, data: op.data, merge: op.merge === true })
    }
    const batch = adminDb.batch()
    for (const op of parsed) {
      const ref = adminDb.doc(op.path)
      if (op.type === 'delete') {
        batch.delete(ref)
      } else {
        const data = { ...op.data, updatedAt: FieldValue.serverTimestamp() }
        if (op.merge) batch.set(ref, data, { merge: true })
        else batch.set(ref, data)
      }
    }
    await batch.commit()
    await audit(req, 'catalog.write', parsed.map((op) => op.path).slice(0, 20).join(', '), { count: parsed.length })
    res.json({ ok: true })
  } catch (error) {
    console.error('admin catalog batch error:', error)
    res.status(500).json({ error: 'No se pudo guardar el catálogo.' })
  }
})

/** Borra una reseña (y descuenta su nota del restaurante, solo si existía). */
router.post('/reviews/delete', async (req: Request, res: Response) => {
  try {
    const { companyId, customerUid, indexId } = req.body as Record<string, unknown>
    const idOk = (value: unknown): value is string => typeof value === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(value)
    if (!idOk(companyId) || !idOk(customerUid)) {
      res.status(400).json({ error: 'Reseña no válida.' })
      return
    }
    const reviewRef = adminDb.collection('companies').doc(companyId).collection('reviews').doc(customerUid)
    // La ficha de la lista general se llama «local_cliente»: sin ella, la reseña seguía saliendo.
    const indexRef = adminDb.collection('reviewIndex').doc(idOk(indexId) ? indexId : `${companyId}_${customerUid}`)
    const snap = await reviewRef.get()
    if (!snap.exists) {
      await indexRef.delete().catch(() => undefined)
      res.json({ ok: true, deleted: false })
      return
    }
    const data = snap.data() ?? {}
    const rating = typeof data.rating === 'number' ? data.rating : 0
    const hasPhoto = data.hasPhoto === true
    const mediaItems = Array.isArray(data.mediaItems) ? data.mediaItems : []
    const adelinas = typeof data.adelinasEarned === 'number'
      ? data.adelinasEarned
      : computeReviewAdelinas(rating, hasPhoto, mediaItems as { type: 'image' | 'video'; url: string }[])
    const companyRef = adminDb.collection('companies').doc(companyId)
    await adminDb.runTransaction(async (transaction) => {
      const company = (await transaction.get(companyRef)).data()
      const num = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) ? value : 0)
      transaction.delete(reviewRef)
      transaction.delete(indexRef)
      if (company) {
        // Nunca por debajo de cero (con restas sueltas la nota podía quedar negativa).
        transaction.update(companyRef, {
          reviewCount: Math.max(0, num(company.reviewCount) - 1),
          reviewRatingSum: Math.max(0, num(company.reviewRatingSum) - rating),
          reviewAdelinas: Math.max(0, num(company.reviewAdelinas) - adelinas),
        })
      }
    })
    void adminDb.recursiveDelete(reviewRef.collection('helpfulVotes')).catch(() => undefined)
    void syncCompanyGamificationDoc(companyId, { fresh: true }).catch(() => undefined)
    await audit(req, 'review.delete', `${companyId}/${customerUid}`, { rating })
    res.json({ ok: true, deleted: true })
  } catch (error) {
    console.error('admin review delete error:', error)
    res.status(500).json({ error: 'No se pudo borrar la reseña.' })
  }
})

/** Obliga al restaurante a cambiar la contraseña al entrar. */
router.post('/companies/:id/must-change-password', async (req: Request, res: Response) => {
  try {
    const companyId = String(req.params.id ?? '').trim()
    const ownerUid = typeof req.body?.ownerUid === 'string' ? req.body.ownerUid.trim() : ''
    if (!companyId || !ownerUid) {
      res.status(400).json({ error: 'Datos no válidos.' })
      return
    }
    const companySnap = await adminDb.collection('companies').doc(companyId).get()
    if (!companySnap.exists || companySnap.data()?.ownerUid !== ownerUid) {
      res.status(404).json({ error: 'Restaurante no encontrado.' })
      return
    }
    await adminDb.collection('users').doc(ownerUid).update({ mustChangePassword: true })
    await adminDb.collection('companyCredentials').doc(companyId).set(
      { mustChangePassword: true, updatedAt: FieldValue.serverTimestamp() },
      { merge: true },
    )
    await audit(req, 'company.must-change-password', companyId, {})
    res.json({ ok: true })
  } catch (error) {
    console.error('admin must-change-password error:', error)
    res.status(500).json({ error: 'No se pudo marcar el cambio de contraseña.' })
  }
})

/**
 * Regala un marco de tarjeta: a un local (companyId) o a todos (all: true).
 * Le llega un aviso para reclamarlo en Compite › Perfil competidor.
 */
router.post('/card-frames/gift', async (req: Request, res: Response) => {
  try {
    const body = (req.body ?? {}) as { frameId?: unknown; note?: unknown; companyId?: unknown; all?: unknown }
    if (!isCardFrameId(body.frameId)) {
      res.status(400).json({ error: 'Ese marco no existe.' })
      return
    }
    const frameId = body.frameId
    const note = typeof body.note === 'string' ? body.note : ''
    const companyId = typeof body.companyId === 'string' ? body.companyId.trim() : ''
    let ids: string[]
    if (body.all === true) {
      // Las fichas sin reclamar no tienen panel: no hay nadie que reclame el regalo.
      ids = (await adminDb.collection('companies').select('unclaimed').limit(5000).get()).docs
        .filter((doc) => doc.get('unclaimed') !== true)
        .map((doc) => doc.id)
    } else if (companyId) {
      const exists = (await adminDb.collection('companies').doc(companyId).get()).exists
      if (!exists) {
        res.status(404).json({ error: 'Restaurante no encontrado.' })
        return
      }
      ids = [companyId]
    } else {
      res.status(400).json({ error: 'Elige un restaurante o «todos».' })
      return
    }
    let gifted = 0
    for (const id of ids) {
      if (await giftCardFrame(id, frameId, note).catch(() => false)) gifted += 1
    }
    await audit(req, 'card-frame.gift', body.all === true ? 'all' : companyId, { frameId, note, gifted })
    res.json({ ok: true, gifted, total: ids.length })
  } catch (error) {
    console.error('admin gift frame error:', error)
    res.status(500).json({ error: 'No se pudo regalar el marco.' })
  }
})

/** Juego limpio: locales con señales de posibles trampas (las calcula el repaso nocturno). */
router.get('/fraud-alerts', async (_req: Request, res: Response) => {
  try {
    const snap = await adminDb.collection('fraudAlerts').orderBy('score', 'desc').limit(100).get()
    const ids = snap.docs.map((doc) => doc.id)
    const stats = ids.length
      ? await adminDb.getAll(...ids.map((id) => adminDb.collection('companyGamification').doc(id)))
      : []
    const banById = new Map(stats.map((doc) => [doc.id, activeFraudBan(doc.data())]))
    res.json({
      alerts: snap.docs.map((doc) => {
        const data = doc.data()
        return {
          companyId: doc.id,
          name: String(data.name ?? ''),
          slug: String(data.slug ?? ''),
          score: Number(data.score) || 0,
          signals: Array.isArray(data.signals) ? data.signals : [],
          updatedAt: data.updatedAt?.toDate?.()?.toISOString?.() ?? null,
          ban: banById.get(doc.id) ?? null,
        }
      }),
    })
  } catch (error) {
    console.error('admin fraud alerts error:', error)
    res.status(500).json({ error: 'No se pudieron cargar las alertas.' })
  }
})

/** Pausar Compite a un local (trampa confirmada), opcionalmente quitándole los premios. */
router.post('/companies/:id/fraud-ban', async (req: Request, res: Response) => {
  try {
    const companyId = String(req.params.id ?? '').trim()
    const body = (req.body ?? {}) as { days?: unknown; reason?: unknown; removeRewards?: unknown }
    const days = Number(body.days)
    if (!companyId || !Number.isFinite(days) || days < 1) {
      res.status(400).json({ error: 'Indica cuántos días.' })
      return
    }
    if (!(await adminDb.collection('companies').doc(companyId).get()).exists) {
      res.status(404).json({ error: 'Restaurante no encontrado.' })
      return
    }
    const ban = await setFraudBan(companyId, {
      days,
      reason: typeof body.reason === 'string' ? body.reason : '',
      removeRewards: body.removeRewards === true,
    })
    await audit(req, 'company.fraud-ban', companyId, { days, removeRewards: body.removeRewards === true, reason: ban.reason })
    res.json({ ok: true, ban })
  } catch (error) {
    console.error('admin fraud ban error:', error)
    res.status(500).json({ error: 'No se pudo pausar Compite.' })
  }
})

/** Quitar la pausa de Compite. */
router.post('/companies/:id/fraud-ban/lift', async (req: Request, res: Response) => {
  try {
    const companyId = String(req.params.id ?? '').trim()
    if (!companyId) {
      res.status(400).json({ error: 'Restaurante no válido.' })
      return
    }
    await liftFraudBan(companyId)
    await audit(req, 'company.fraud-ban-lift', companyId, {})
    res.json({ ok: true })
  } catch (error) {
    console.error('admin fraud ban lift error:', error)
    res.status(500).json({ error: 'No se pudo quitar la pausa.' })
  }
})

/** Repara el índice de acceso de todos los locales y borra contraseñas antiguas en claro. */
router.post('/login-index/sync', async (req: Request, res: Response) => {
  try {
    const [companiesSnap, credentialsSnap] = await Promise.all([
      adminDb.collection('companies').limit(5000).get(),
      adminDb.collection('companyCredentials').limit(5000).get(),
    ])
    const credentials = new Map(credentialsSnap.docs.map((item) => [item.id, item]))
    let synced = 0
    let cleaned = 0
    let skipped = 0
    for (const companyDoc of companiesSnap.docs) {
      // Las fichas sin reclamar no tienen acceso: no se les crea entrada.
      if (companyDoc.data().unclaimed === true) continue
      const cred = credentials.get(companyDoc.id)
      // Sin acceso propio (local de ejemplo…) no hay nada que reparar: con su nombre
      // podía pisar el acceso de un local real que se llame igual.
      if (!cred) continue
      const credData = cred?.data() ?? {}
      if (cred && ('loginPassword' in credData || 'password' in credData)) {
        await cred.ref.update({ loginPassword: FieldValue.delete(), password: FieldValue.delete() })
        cleaned += 1
      }
      const loginName = (credData.loginName as string | undefined) ?? (companyDoc.data().name as string | undefined)
      const authEmail = (credData.authEmail as string | undefined) ?? slugToAuthEmail(String(companyDoc.data().slug ?? ''))
      const loginId = loginName ? slugify(loginName) : ''
      if (loginId && authEmail) {
        const loginRef = adminDb.collection('logins').doc(loginId)
        const current = (await loginRef.get()).data()
        // Nunca se quita la entrada de otro local (o de un cliente) con el mismo nombre.
        if (current && (current.role !== 'company' || (current.companyId && current.companyId !== companyDoc.id))) {
          skipped += 1
          continue
        }
        await loginRef.set({
          loginName: loginName!.trim(),
          authEmail,
          role: 'company',
          companyId: companyDoc.id,
        })
        synced += 1
      }
    }
    await audit(req, 'login-index.sync', 'all', { synced, cleaned, skipped })
    res.json({ ok: true, synced, cleaned, skipped })
  } catch (error) {
    console.error('admin login index sync error:', error)
    res.status(500).json({ error: 'No se pudo sincronizar el acceso.' })
  }
})

export default router
