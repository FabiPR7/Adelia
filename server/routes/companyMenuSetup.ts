import { Router, type Request, type Response } from 'express'
import { FieldValue, Timestamp } from 'firebase-admin/firestore'
import { adminDb } from '../firebase-admin.ts'
import { ensureCompanyOwner } from '../auth/verifyRequest.ts'
import { sendSupportInboxEmail } from '../email/supportInbox.ts'
import { resolveAlertEmail } from '../notifications/companyAlerts.ts'

/**
 * «Te montamos la carta»: el local manda fotos de su carta en papel y el equipo
 * de Lunelia se la pasa al panel. Se guarda la petición y llega un correo a soporte.
 */
const router = Router()
type Params = Record<string, string>

export const MAX_MENU_SETUP_PHOTOS = 8
const DAY_MS = 24 * 60 * 60 * 1000

export function cleanMenuSetupPhotos(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  const photos = value
    .filter((item): item is string => typeof item === 'string')
    .map((item) => item.trim())
    .filter((item) => /^https:\/\/res\.cloudinary\.com\/[\w-]+\/image\/upload\/[^\s"'<>]{1,400}$/.test(item))
  return [...new Set(photos)].slice(0, MAX_MENU_SETUP_PHOTOS)
}

router.get('/:companyId/menu-setup', async (req: Request<Params>, res: Response) => {
  try {
    const { companyId } = req.params
    if (!(await ensureCompanyOwner(req, res, companyId))) return
    const snap = await adminDb.collection('menuSetupRequests').doc(companyId).get()
    const data = snap.data()
    res.json({
      request: data
        ? {
          status: data.status === 'done' ? 'done' : 'pending',
          photos: Array.isArray(data.photos) ? data.photos.length : 0,
          createdAt: data.createdAt instanceof Timestamp ? data.createdAt.toDate().toISOString() : null,
        }
        : null,
    })
  } catch (error) {
    console.error('menu setup read error:', error)
    res.status(500).json({ error: 'No se pudo cargar la petición.' })
  }
})

router.post('/:companyId/menu-setup', async (req: Request<Params>, res: Response) => {
  try {
    const { companyId } = req.params
    if (!(await ensureCompanyOwner(req, res, companyId))) return
    const photos = cleanMenuSetupPhotos(req.body?.photos)
    if (photos.length === 0) {
      res.status(400).json({ error: 'Sube al menos una foto de tu carta.' })
      return
    }
    const note = typeof req.body?.note === 'string' ? req.body.note.trim().slice(0, 1000) : ''
    const ref = adminDb.collection('menuSetupRequests').doc(companyId)
    const previous = (await ref.get()).data()
    const previousAt = previous?.createdAt instanceof Timestamp ? previous.createdAt.toMillis() : 0
    if (previous?.status === 'pending' && Date.now() - previousAt < DAY_MS) {
      res.status(429).json({ error: 'Ya nos has mandado tu carta hoy. Te avisamos cuando esté.' })
      return
    }

    const company = (await adminDb.collection('companies').doc(companyId).get()).data() ?? {}
    const replyTo = await resolveAlertEmail(company)
    await ref.set({
      companyId,
      companyName: String(company.name ?? ''),
      photos,
      note,
      contactEmail: replyTo,
      status: 'pending',
      createdAt: FieldValue.serverTimestamp(),
    })
    await sendSupportInboxEmail({
      subject: `Montar carta: ${String(company.name ?? companyId)}`,
      heading: 'Un local pide que le montemos la carta',
      fields: [
        ['Local', String(company.name ?? '')],
        ['Id', companyId],
        ['Correo', replyTo],
        ['Teléfono', String(company.phone ?? '')],
        ...photos.map((url, index): [string, string] => [`Foto ${index + 1}`, url]),
      ],
      message: note || '(sin nota)',
      replyTo,
    }).catch((error) => console.error('menu setup email error:', error))
    res.json({ ok: true })
  } catch (error) {
    console.error('menu setup error:', error)
    res.status(500).json({ error: 'No se pudo enviar. Inténtalo otra vez.' })
  }
})

export default router
