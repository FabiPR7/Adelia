import type { NextFunction, Request, Response } from 'express'
import { adminAuth, adminDb, canUseAdminSdk } from '../firebase-admin.ts'
import { getUserRoleWithRest, verifyIdTokenWithRest } from '../rest-firebase.ts'
import { ADMIN_2FA_REQUIRED, hasAdminSecondFactor } from './adminTwoFactor.ts'

export interface VerifiedRequestUser {
  uid: string
  email: string
  /** El correo está verificado: solo así cuentan las reservas hechas como invitado con ese correo. */
  emailVerified: boolean
  data: FirebaseFirestore.DocumentData
  /** Token ya comprobado (hora de inicio de sesión, marca del segundo paso del admin…). */
  decoded: Awaited<ReturnType<typeof adminAuth.verifyIdToken>>
}

/** Falta la sesión o no vale: la ruta debe responder 401, no 500. */
export class RequestAuthError extends Error {}

/** 401 si el fallo es de sesión (falta, caducada, bloqueada…); 500 si es otra cosa. */
export function authErrorStatus(error: unknown): 401 | 500 {
  return error instanceof RequestAuthError ? 401 : 500
}

/** Admin de verdad: rol admin y esta sesión ha pasado el código del móvil. */
export function isVerifiedAdmin(user: VerifiedRequestUser): boolean {
  return user.data.role === 'admin' && hasAdminSecondFactor(user.decoded)
}

function bearerToken(req: Request): string {
  const header = req.headers.authorization
  return header?.startsWith('Bearer ') ? header.slice(7) : ''
}

async function verifyRequestUser(req: Request): Promise<VerifiedRequestUser> {
  const token = bearerToken(req)
  if (!token) {
    throw new RequestAuthError('No autorizado.')
  }

  // Si la entrada de /api/customer ya comprobó el token, se reutiliza.
  const cached = req.res?.locals?.decodedToken as Awaited<ReturnType<typeof adminAuth.verifyIdToken>> | undefined
  let decoded = cached
  if (!decoded) {
    try {
      decoded = await adminAuth.verifyIdToken(token)
    } catch {
      throw new RequestAuthError('Tu sesión ha caducado. Vuelve a iniciar sesión.')
    }
  }
  const userSnap = await adminDb.collection('users').doc(decoded.uid).get()
  if (!userSnap.exists) {
    throw new RequestAuthError('Perfil no encontrado.')
  }

  const data = userSnap.data()!
  if (data.blocked === true) {
    throw new RequestAuthError('No autorizado.')
  }

  const email = typeof data.email === 'string'
    ? data.email.trim().toLowerCase()
    : decoded.email?.trim().toLowerCase() ?? ''

  return { uid: decoded.uid, email, emailVerified: decoded.email_verified === true, data, decoded }
}

export async function verifyCustomerUid(req: Request): Promise<VerifiedRequestUser> {
  const user = await verifyRequestUser(req)
  if (user.data.role !== 'customer' || !user.email) {
    throw new RequestAuthError('Debes iniciar sesión como cliente.')
  }
  return user
}

export async function verifyCompanyOwner(
  req: Request,
  companyId: string,
): Promise<VerifiedRequestUser> {
  const user = await verifyRequestUser(req)
  const companySnap = await adminDb.collection('companies').doc(companyId).get()
  if (
    !isVerifiedAdmin(user)
    && user.data.companyId !== companyId
    && companySnap.data()?.ownerUid !== user.uid
  ) {
    throw new Error('No tienes acceso a este restaurante.')
  }
  return user
}

export async function ensureCompanyOwner(
  req: Request,
  res: Response,
  companyId: string,
): Promise<boolean> {
  try {
    if (!companyId.trim()) {
      res.status(400).json({ error: 'Restaurante no válido.' })
      return false
    }
    await verifyCompanyOwner(req, companyId)
    return true
  } catch (error) {
    const message = error instanceof Error ? error.message : 'No autorizado.'
    const status = message.includes('acceso') ? 403 : 401
    res.status(status).json({ error: message })
    return false
  }
}

export async function verifyCompanyAccount(req: Request): Promise<VerifiedRequestUser & { companyId: string }> {
  const user = await verifyRequestUser(req)
  const companyId = typeof user.data.companyId === 'string' ? user.data.companyId.trim() : ''
  if (user.data.role !== 'company' || !companyId) {
    throw new RequestAuthError('Debes iniciar sesión como restaurante.')
  }
  return { ...user, companyId }
}

export async function verifySignedInUser(req: Request): Promise<VerifiedRequestUser> {
  return verifyRequestUser(req)
}

/**
 * Solo para desarrollo local sin serviceAccountKey.json. En producción la
 * función corre en Cloud (`isCloudRuntime`) y siempre usa el Admin SDK, así que
 * esta ruta REST queda desactivada salvo que se pida explícitamente.
 */
const allowRestAdminFallback = process.env.ALLOW_REST_ADMIN_FALLBACK === 'true'

export async function verifyAdmin(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  try {
    if (!canUseAdminSdk) {
      if (!allowRestAdminFallback) {
        res.status(503).json({
          error:
            'Verificación de administrador no disponible en este entorno. '
            + 'Configura serviceAccountKey.json o ALLOW_REST_ADMIN_FALLBACK=true.',
        })
        return
      }
      const token = bearerToken(req)
      if (!token) {
        res.status(401).json({ error: 'No autorizado.' })
        return
      }
      const decoded = await verifyIdTokenWithRest(token)
      const role = await getUserRoleWithRest(token, decoded.uid)
      if (role !== 'admin') {
        res.status(403).json({ error: 'Solo el administrador puede realizar esta acción.' })
        return
      }
      next()
      return
    }

    const user = await verifyRequestUser(req)
    if (user.data.role !== 'admin') {
      res.status(403).json({ error: 'Solo el administrador puede realizar esta acción.' })
      return
    }
    if (!hasAdminSecondFactor(user.decoded)) {
      res.status(403).json({ error: 'Escribe el código de tu app del móvil para entrar al admin.', code: ADMIN_2FA_REQUIRED })
      return
    }
    next()
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Token inválido o expirado.'
    res.status(401).json({ error: message })
  }
}

/**
 * Entrada de todas las rutas de clientes: sin sesión o con una sesión falsa o
 * caducada responde 401 al momento (antes algunas daban 400 o 500). El token ya
 * comprobado se guarda para que la ruta no lo vuelva a comprobar.
 */
export async function requireCustomerSession(req: Request, res: Response, next: NextFunction): Promise<void> {
  if (req.method === 'OPTIONS') {
    next()
    return
  }
  const token = bearerToken(req)
  if (!token) {
    res.status(401).json({ error: 'Debes iniciar sesión.' })
    return
  }
  try {
    res.locals.decodedToken = await adminAuth.verifyIdToken(token)
  } catch {
    res.status(401).json({ error: 'Tu sesión ha caducado. Vuelve a entrar.' })
    return
  }
  next()
}
