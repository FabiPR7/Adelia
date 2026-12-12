import { Router, type Request, type Response } from 'express'
import { FieldValue } from 'firebase-admin/firestore'
import { adminAuth, adminDb } from '../firebase-admin.ts'
import { verifySignedInUser, type VerifiedRequestUser } from '../auth/verifyRequest.ts'
import { hasAdminSecondFactor, newTotpSecret, totpUri, verifyTotp } from '../auth/adminTwoFactor.ts'

/**
 * Código del móvil del administrador (ver server/auth/adminTwoFactor.ts).
 * - status: si ya tiene la app vinculada y si esta sesión ya puso el código.
 * - enroll/start + enroll/confirm: vincular la app la primera vez (QR + un código).
 * - verify: poner el código al entrar; marca esta sesión como admin.
 * Una vez vinculada, aquí no se puede volver a vincular otra app: si se pierde el
 * móvil, se borra `adminSecurity/{uid}` desde la consola o con la clave del servidor.
 */
const router = Router()
const secretsRef = (uid: string) => adminDb.collection('adminSecurity').doc(uid)

async function requireAdmin(req: Request, res: Response): Promise<VerifiedRequestUser | null> {
  try {
    const user = await verifySignedInUser(req)
    if (user.data.role !== 'admin') {
      res.status(403).json({ error: 'Solo el administrador puede hacer esto.' })
      return null
    }
    return user
  } catch {
    res.status(401).json({ error: 'Tu sesión ha caducado. Vuelve a entrar.' })
    return null
  }
}

/** Marca esta sesión (su hora de inicio) como verificada, sin borrar otras marcas del usuario. */
async function markSessionVerified(user: VerifiedRequestUser): Promise<void> {
  const record = await adminAuth.getUser(user.uid)
  await adminAuth.setCustomUserClaims(user.uid, { ...(record.customClaims ?? {}), admin2fa: user.decoded.auth_time })
}

router.get('/status', async (req: Request, res: Response) => {
  const user = await requireAdmin(req, res)
  if (!user) return
  const data = (await secretsRef(user.uid).get()).data()
  res.json({ enrolled: data?.enrolled === true, verified: hasAdminSecondFactor(user.decoded) })
})

router.post('/enroll/start', async (req: Request, res: Response) => {
  const user = await requireAdmin(req, res)
  if (!user) return
  const ref = secretsRef(user.uid)
  if ((await ref.get()).data()?.enrolled === true) {
    res.status(409).json({ error: 'Ya tienes una app vinculada.' })
    return
  }
  const secret = newTotpSecret()
  await ref.set({ pendingSecret: secret, pendingAt: FieldValue.serverTimestamp() }, { merge: true })
  res.json({ secret, uri: totpUri(secret, user.email || 'admin') })
})

router.post('/enroll/confirm', async (req: Request, res: Response) => {
  const user = await requireAdmin(req, res)
  if (!user) return
  const ref = secretsRef(user.uid)
  const data = (await ref.get()).data()
  if (data?.enrolled === true) {
    res.status(409).json({ error: 'Ya tienes una app vinculada.' })
    return
  }
  const pending = typeof data?.pendingSecret === 'string' ? data.pendingSecret : ''
  const counter = pending ? verifyTotp(pending, String(req.body?.code ?? '')) : null
  if (counter === null) {
    res.status(400).json({ error: 'El código no es correcto. Mira el que sale ahora en la app.' })
    return
  }
  await ref.set({
    secret: pending,
    enrolled: true,
    lastCounter: counter,
    enrolledAt: FieldValue.serverTimestamp(),
    pendingSecret: FieldValue.delete(),
    pendingAt: FieldValue.delete(),
  }, { merge: true })
  await markSessionVerified(user)
  res.json({ ok: true })
})

router.post('/verify', async (req: Request, res: Response) => {
  const user = await requireAdmin(req, res)
  if (!user) return
  const ref = secretsRef(user.uid)
  const ok = await adminDb.runTransaction(async (transaction) => {
    const data = (await transaction.get(ref)).data()
    if (data?.enrolled !== true || typeof data.secret !== 'string') return null
    const counter = verifyTotp(data.secret, String(req.body?.code ?? ''))
    // El mismo código no vale dos veces (si alguien lo ve por encima del hombro).
    if (counter === null || counter <= Number(data.lastCounter ?? -1)) return false
    transaction.update(ref, { lastCounter: counter, lastVerifiedAt: FieldValue.serverTimestamp() })
    return true
  })
  if (ok === null) {
    res.status(409).json({ error: 'Primero vincula la app del móvil.' })
    return
  }
  if (!ok) {
    res.status(400).json({ error: 'El código no es correcto. Mira el que sale ahora en la app.' })
    return
  }
  await markSessionVerified(user)
  res.json({ ok: true })
})

export default router
