import { Router, type Request, type Response } from 'express'
import { FieldValue } from 'firebase-admin/firestore'
import { adminDb } from '../firebase-admin.ts'
import { ensureCompanyOwner } from '../auth/verifyRequest.ts'
import { createCustomerNotification } from '../notifications/service.ts'
import { activeTodayOffer, cleanTodayOfferText, isValidOfferTime, madridToday } from '../../src/utils/todayOffer.ts'

/**
 * «Mesas libres hoy»: el local lanza un aviso para hoy. Sale en su ficha hasta la
 * hora indicada y, la primera vez del día, llega a quienes lo tienen en favoritos
 * (un aviso por persona y día, aunque lo cambie).
 */
const router = Router()
type Params = Record<string, string>
const MAX_NOTIFIED = 2000
const NOTIFY_BATCH = 25

export async function notifyFavoritesOfTodayOffer(companyId: string, slug: string, name: string, text: string, day: string): Promise<number> {
  if (!slug) return 0
  const snap = await adminDb.collection('users')
    .where('favoriteSlugs', 'array-contains', slug)
    .select()
    .limit(MAX_NOTIFIED)
    .get()
  let sent = 0
  // De 25 en 25: rápido aunque el local tenga muchos favoritos, sin saturar la base.
  for (let start = 0; start < snap.docs.length; start += NOTIFY_BATCH) {
    const batch = snap.docs.slice(start, start + NOTIFY_BATCH)
    const results = await Promise.all(batch.map((userSnap) => createCustomerNotification(userSnap.id, {
      type: 'today_offer',
      title: `Hoy en ${name}`,
      body: text,
      icon: '🍽️',
      actionUrl: `/reservar/${slug}`,
      actionLabel: 'Reservar',
      data: { companyId },
      dedupeKey: `today-offer-${companyId}-${day}`,
    }).catch(() => false)))
    sent += results.filter(Boolean).length
  }
  return sent
}

router.get('/:companyId/today-offer', async (req: Request<Params>, res: Response) => {
  try {
    const { companyId } = req.params
    if (!(await ensureCompanyOwner(req, res, companyId))) return
    const data = (await adminDb.collection('companies').doc(companyId).get()).data() ?? {}
    res.json({ offer: activeTodayOffer(data.todayOffer), notifiedToday: data.todayOfferNotifiedDay === madridToday().day })
  } catch (error) {
    console.error('today offer read error:', error)
    res.status(500).json({ error: 'No se pudo cargar el aviso de hoy.' })
  }
})

router.put('/:companyId/today-offer', async (req: Request<Params>, res: Response) => {
  try {
    const { companyId } = req.params
    if (!(await ensureCompanyOwner(req, res, companyId))) return
    const text = cleanTodayOfferText(req.body?.text)
    const until = req.body?.until
    const { day, time } = madridToday()
    if (text.length < 4) {
      res.status(400).json({ error: 'Escribe qué ofreces hoy (por ejemplo, «20 % en la cena»).' })
      return
    }
    if (!isValidOfferTime(until) || until <= time) {
      res.status(400).json({ error: 'Elige una hora de hoy que aún no haya pasado.' })
      return
    }
    const ref = adminDb.collection('companies').doc(companyId)
    const company = (await ref.get()).data() ?? {}
    if (company.unclaimed === true) {
      res.status(403).json({ error: 'Esta ficha aún no está reclamada.' })
      return
    }
    const firstToday = company.todayOfferNotifiedDay !== day
    await ref.update({
      todayOffer: { text, day, until },
      ...(firstToday ? { todayOfferNotifiedDay: day } : {}),
      updatedAt: FieldValue.serverTimestamp(),
    })
    const notified = firstToday
      ? await notifyFavoritesOfTodayOffer(companyId, String(company.slug ?? ''), String(company.name ?? 'tu local favorito'), text, day)
        .catch((error) => { console.error('today offer notify error:', error); return 0 })
      : 0
    res.json({ offer: { text, day, until }, notified })
  } catch (error) {
    console.error('today offer save error:', error)
    res.status(500).json({ error: 'No se pudo publicar el aviso.' })
  }
})

router.delete('/:companyId/today-offer', async (req: Request<Params>, res: Response) => {
  try {
    const { companyId } = req.params
    if (!(await ensureCompanyOwner(req, res, companyId))) return
    await adminDb.collection('companies').doc(companyId).update({ todayOffer: FieldValue.delete(), updatedAt: FieldValue.serverTimestamp() })
    res.json({ ok: true })
  } catch (error) {
    console.error('today offer delete error:', error)
    res.status(500).json({ error: 'No se pudo quitar el aviso.' })
  }
})

export default router
