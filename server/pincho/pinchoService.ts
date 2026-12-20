import { randomBytes, timingSafeEqual } from 'node:crypto'
import { FieldValue } from 'firebase-admin/firestore'
import { adminDb } from '../firebase-admin.ts'
import { readGamificationFromDocs, userGamificationRef, writeGamification } from '../data/userGamification.ts'
import { createCustomerNotification } from '../notifications/service.ts'
import {
  buildPinchoRoutes,
  PINCHO_ROUTE_REWARD_LUNIS,
  pinchoWeekKey,
  sanitizePinchoPote,
  type PinchoBar,
  type PinchoRoute,
} from '../../src/utils/pinchoRoutes.ts'

/**
 * Ruta de pincho pote en el servidor: los bares que lo dan, las rutas de la semana
 * (calculadas, no guardadas: salen siempre iguales para la misma semana), el QR de
 * cada barra y lo que lleva cada cliente.
 */
const CACHE_MS = 10 * 60_000
let cache: { at: number; weekKey: string; routes: PinchoRoute[] } | null = null

function firstPhoto(data: FirebaseFirestore.DocumentData): string {
  const photos = Array.isArray(data.photos) ? data.photos.filter((item: unknown): item is string => typeof item === 'string') : []
  const index = typeof data.mainPhotoIndex === 'number' ? data.mainPhotoIndex : 0
  return photos[index] ?? photos[0] ?? (typeof data.logoUrl === 'string' ? data.logoUrl : '')
}

export async function loadPinchoBars(): Promise<Array<PinchoBar & { municipality: string }>> {
  const snap = await adminDb.collection('companies')
    .where('pinchoPote.enabled', '==', true)
    .select('name', 'slug', 'latitude', 'longitude', 'photos', 'mainPhotoIndex', 'logoUrl', 'location', 'municipality', 'pinchoPote', 'unclaimed', 'deactivated')
    .limit(1000)
    .get()
  const bars: Array<PinchoBar & { municipality: string }> = []
  for (const docSnap of snap.docs) {
    const data = docSnap.data()
    if (data.unclaimed === true || data.deactivated === true) continue
    if (typeof data.latitude !== 'number' || typeof data.longitude !== 'number') continue
    const pincho = sanitizePinchoPote(data.pinchoPote)
    bars.push({
      companyId: docSnap.id,
      slug: String(data.slug ?? ''),
      name: String(data.name ?? ''),
      latitude: data.latitude,
      longitude: data.longitude,
      photo: firstPhoto(data),
      address: String(data.location ?? ''),
      description: pincho.description,
      days: pincho.days,
      municipality: String(data.municipality ?? ''),
    })
  }
  return bars
}

export async function getWeekRoutes(now = new Date()): Promise<PinchoRoute[]> {
  const weekKey = pinchoWeekKey(now)
  if (cache && cache.weekKey === weekKey && Date.now() - cache.at < CACHE_MS) return cache.routes
  const bars = await loadPinchoBars()
  const routes = buildPinchoRoutes(bars, weekKey, (bar) => (bar as PinchoBar & { municipality: string }).municipality)
    .map((route) => ({ ...route, bars: route.bars.map(({ municipality: _municipality, ...bar }: PinchoBar & { municipality?: string }) => bar) }))
  cache = { at: Date.now(), weekKey, routes }
  return routes
}

export function forgetPinchoRoutes(): void {
  cache = null
}

const privateRef = (companyId: string) => adminDb.collection('companies').doc(companyId).collection('private').doc('pincho')

/** La clave del QR de la barra (se crea la primera vez). */
export async function getOrCreatePinchoToken(companyId: string): Promise<string> {
  const ref = privateRef(companyId)
  return adminDb.runTransaction(async (transaction) => {
    const snap = await transaction.get(ref)
    const current = snap.data()?.token
    if (typeof current === 'string' && current.length >= 16) return current
    const token = randomBytes(12).toString('base64url')
    transaction.set(ref, { token, createdAt: FieldValue.serverTimestamp() }, { merge: true })
    return token
  })
}

async function tokenMatches(companyId: string, token: string): Promise<boolean> {
  const current = (await privateRef(companyId).get()).data()?.token
  if (typeof current !== 'string' || !token) return false
  const a = Buffer.from(current)
  const b = Buffer.from(token)
  return a.length === b.length && timingSafeEqual(a, b)
}

const progressRef = (uid: string, routeId: string) => adminDb.collection('pinchoProgress').doc(`${uid}_${routeId}`)

export interface PinchoProgress {
  routeId: string
  visited: string[]
  completed: boolean
  rewardLunis: number
}

export async function getCustomerProgress(uid: string, now = new Date()): Promise<PinchoProgress[]> {
  const routes = await getWeekRoutes(now)
  if (routes.length === 0) return []
  const snaps = await adminDb.getAll(...routes.map((route) => progressRef(uid, route.id)))
  return snaps.filter((snap) => snap.exists).map((snap) => {
    const data = snap.data() ?? {}
    return {
      routeId: String(data.routeId ?? ''),
      visited: Array.isArray(data.visited) ? data.visited.filter((item: unknown): item is string => typeof item === 'string') : [],
      completed: data.completedAt != null,
      rewardLunis: PINCHO_ROUTE_REWARD_LUNIS,
    }
  })
}

export class PinchoError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message)
  }
}

/**
 * Apunta la visita a un bar (QR de su barra). Al completar la ruta se suman los
 * Lunis una sola vez, en la misma operación que marca la ruta como hecha.
 */
export async function checkInPinchoBar(uid: string, companyId: string, token: string, now = new Date()): Promise<{
  route: PinchoRoute
  visited: string[]
  completedNow: boolean
  completed: boolean
}> {
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(companyId)) throw new PinchoError('Este QR no es válido.')
  if (!(await tokenMatches(companyId, token))) throw new PinchoError('Este QR no es el de la barra del bar. Pide al camarero que te lo enseñe.')
  const route = (await getWeekRoutes(now)).find((item) => item.bars.some((bar) => bar.companyId === companyId))
  if (!route) throw new PinchoError('Este bar no está en la ruta de esta semana. ¡Mira la ruta en Lunelia!', 404)

  const ref = progressRef(uid, route.id)
  const result = await adminDb.runTransaction(async (transaction) => {
    const userRef = adminDb.collection('users').doc(uid)
    const [progressSnap, userSnap, gameSnap] = await Promise.all([
      transaction.get(ref),
      transaction.get(userRef),
      transaction.get(userGamificationRef(uid)),
    ])
    const data = progressSnap.data() ?? {}
    const visited = Array.isArray(data.visited) ? data.visited.filter((item: unknown): item is string => typeof item === 'string') : []
    if (!visited.includes(companyId)) visited.push(companyId)
    const already = data.completedAt != null
    const completed = route.bars.every((bar) => visited.includes(bar.companyId))
    const completedNow = completed && !already
    transaction.set(ref, {
      uid,
      routeId: route.id,
      weekKey: route.weekKey,
      visited,
      visitedAt: { [companyId]: FieldValue.serverTimestamp() },
      updatedAt: FieldValue.serverTimestamp(),
      ...(completedNow ? { completedAt: FieldValue.serverTimestamp(), rewardLunis: PINCHO_ROUTE_REWARD_LUNIS } : {}),
    }, { merge: true })
    if (completedNow && userSnap.exists) {
      const state = { ...readGamificationFromDocs(gameSnap.data(), userSnap.data()) }
      const adelinas = (typeof state.adelinas === 'number' ? state.adelinas : 0) + PINCHO_ROUTE_REWARD_LUNIS
      writeGamification(transaction, uid, { ...state, adelinas })
    }
    return { visited, completedNow, completed }
  })

  if (result.completedNow) {
    await createCustomerNotification(uid, {
      type: 'mission_completed',
      title: '¡Ruta de pincho pote completada!',
      body: `Has visitado los ${route.bars.length} bares. Te hemos sumado ${PINCHO_ROUTE_REWARD_LUNIS} Lunis.`,
      icon: '🍢',
      actionUrl: '/ruta-pincho',
      dedupeKey: `pincho-done-${route.id}`,
    }).catch(() => false)
  }
  return { route, ...result }
}
