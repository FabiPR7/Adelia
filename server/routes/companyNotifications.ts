import { Router, type Request, type Response } from 'express'
import { Timestamp } from 'firebase-admin/firestore'
import { verifyCompanyAccount } from '../auth/verifyRequest.ts'
import { adminDb } from '../firebase-admin.ts'
import {
  companyGamificationRef,
  companyNotificationsRef,
} from '../notifications/companyNotifications.ts'

const router = Router()

function mapNotificationDoc(id: string, data: FirebaseFirestore.DocumentData) {
  const createdAt = data.createdAt instanceof Timestamp
    ? data.createdAt.toDate().toISOString()
    : new Date().toISOString()
  const readAt = data.readAt instanceof Timestamp
    ? data.readAt.toDate().toISOString()
    : null

  return {
    id,
    type: data.type,
    title: data.title,
    body: data.body,
    icon: data.icon ?? '🔔',
    read: data.read === true,
    readAt,
    createdAt,
    actionTab: typeof data.actionTab === 'string' ? data.actionTab : 'compite-missions',
    actionLabel: data.actionLabel ?? null,
    data: data.data ?? {},
    dedupeKey: data.dedupeKey ?? id,
  }
}

router.get('/notifications', async (req: Request, res: Response) => {
  try {
    const account = await verifyCompanyAccount(req)
    const limit = Math.max(1, Math.min(Math.trunc(Number(req.query.limit)) || 50, 100))
    const snapshot = await companyNotificationsRef(account.companyId)
      .orderBy('createdAt', 'desc')
      .limit(limit)
      .get()
    const statsSnap = await companyGamificationRef(account.companyId).get()
    const unreadCount = typeof statsSnap.data()?.unreadCount === 'number'
      ? statsSnap.data()?.unreadCount as number
      : snapshot.docs.filter((docSnap) => docSnap.data().read !== true).length

    res.json({
      notifications: snapshot.docs.map((docSnap) => mapNotificationDoc(docSnap.id, docSnap.data())),
      unreadCount,
    })
  } catch (error) {
    const message = error instanceof Error ? error.message : 'No se pudieron cargar las notificaciones.'
    res.status(message.includes('sesión') ? 401 : 500).json({ error: message })
  }
})

router.post('/notifications/:id/read', async (req: Request, res: Response) => {
  try {
    const account = await verifyCompanyAccount(req)
    const notificationRef = companyNotificationsRef(account.companyId).doc(String(req.params.id))
    const statsRef = companyGamificationRef(account.companyId)
    // En una transacción: dos toques seguidos ya no restan dos veces del contador.
    const found = await adminDb.runTransaction(async (transaction) => {
      const [snap, statsSnap] = await Promise.all([transaction.get(notificationRef), transaction.get(statsRef)])
      if (!snap.exists) return false
      if (snap.data()?.read !== true) {
        transaction.update(notificationRef, { read: true, readAt: Timestamp.now() })
        const unread = Number(statsSnap.data()?.unreadCount) || 0
        transaction.set(statsRef, { unreadCount: Math.max(0, unread - 1) }, { merge: true })
      }
      return true
    })
    if (!found) {
      res.status(404).json({ error: 'Notificación no encontrada.' })
      return
    }
    res.json({ success: true })
  } catch (error) {
    const message = error instanceof Error ? error.message : 'No se pudo marcar como leída.'
    res.status(message.includes('sesión') ? 401 : 500).json({ error: message })
  }
})

router.post('/notifications/read-all', async (req: Request, res: Response) => {
  try {
    const account = await verifyCompanyAccount(req)
    // De 400 en 400 hasta que no quede ninguno (antes solo los 100 primeros y el
    // contador se ponía a 0 aunque quedaran avisos sin leer).
    const now = Timestamp.now()
    for (let round = 0; round < 25; round += 1) {
      const snapshot = await companyNotificationsRef(account.companyId)
        .where('read', '==', false)
        .limit(400)
        .get()
      if (snapshot.empty) break
      const batch = adminDb.batch()
      for (const docSnap of snapshot.docs) {
        batch.update(docSnap.ref, { read: true, readAt: now })
      }
      await batch.commit()
      if (snapshot.size < 400) break
    }
    await companyGamificationRef(account.companyId).set({ unreadCount: 0 }, { merge: true })
    res.json({ success: true })
  } catch (error) {
    const message = error instanceof Error ? error.message : 'No se pudieron marcar como leídas.'
    res.status(message.includes('sesión') ? 401 : 500).json({ error: message })
  }
})

export default router
