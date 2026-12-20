import { Router, type Request, type Response } from 'express'
import { FieldValue } from 'firebase-admin/firestore'
import { adminDb } from '../firebase-admin.ts'
import { ensureCompanyOwner, verifyCustomerUid } from '../auth/verifyRequest.ts'
import {
  checkInPinchoBar,
  forgetPinchoRoutes,
  getCustomerProgress,
  getOrCreatePinchoToken,
  getWeekRoutes,
  PinchoError,
  renewPinchoToken,
} from '../pincho/pinchoService.ts'
import { PINCHO_ROUTE_REWARD_LUNIS, sanitizePinchoPote } from '../../src/utils/pinchoRoutes.ts'

type Params = Record<string, string>

/** Rutas de la semana (públicas: cualquiera las puede ver). */
export const publicPinchoRouter = Router()
publicPinchoRouter.get('/routes', async (_req: Request, res: Response) => {
  try {
    const routes = await getWeekRoutes()
    res.set('Cache-Control', 'public, max-age=300')
    res.json({ routes, rewardLunis: PINCHO_ROUTE_REWARD_LUNIS })
  } catch (error) {
    console.error('pincho routes error:', error)
    res.status(500).json({ error: 'No se pudo cargar la ruta de esta semana.' })
  }
})

/** Lo que lleva el cliente y apuntar la visita al escanear el QR de la barra. */
export const customerPinchoRouter = Router()
customerPinchoRouter.get('/progress', async (req: Request, res: Response) => {
  try {
    const user = await verifyCustomerUid(req)
    res.json({ progress: await getCustomerProgress(user.uid) })
  } catch (error) {
    res.status(401).json({ error: error instanceof Error ? error.message : 'Entra con tu cuenta.' })
  }
})

customerPinchoRouter.post('/checkin', async (req: Request, res: Response) => {
  let uid = ''
  try {
    uid = (await verifyCustomerUid(req)).uid
  } catch (error) {
    res.status(401).json({ error: error instanceof Error ? error.message : 'Entra con tu cuenta.' })
    return
  }
  try {
    const companyId = typeof req.body?.companyId === 'string' ? req.body.companyId : ''
    const token = typeof req.body?.token === 'string' ? req.body.token : ''
    const result = await checkInPinchoBar(uid, companyId, token)
    const bar = result.route.bars.find((item) => item.companyId === companyId)
    res.json({
      barName: bar?.name ?? '',
      visited: result.visited,
      total: result.route.bars.length,
      completed: result.completed,
      completedNow: result.completedNow,
      rewardLunis: PINCHO_ROUTE_REWARD_LUNIS,
      routeId: result.route.id,
    })
  } catch (error) {
    if (error instanceof PinchoError) {
      res.status(error.status).json({ error: error.message })
      return
    }
    console.error('pincho checkin error:', error)
    res.status(500).json({ error: 'No se pudo apuntar la visita. Inténtalo otra vez.' })
  }
})

/** Panel: si el local da pincho pote, qué incluye y el QR de su barra. */
export const companyPinchoRouter = Router()
companyPinchoRouter.get('/:companyId/pincho-pote', async (req: Request<Params>, res: Response) => {
  try {
    const { companyId } = req.params
    if (!(await ensureCompanyOwner(req, res, companyId))) return
    const data = (await adminDb.collection('companies').doc(companyId).get()).data() ?? {}
    const settings = sanitizePinchoPote(data.pinchoPote)
    const token = settings.enabled ? await getOrCreatePinchoToken(companyId) : ''
    const route = settings.enabled ? (await getWeekRoutes()).find((item) => item.bars.some((bar) => bar.companyId === companyId)) : undefined
    res.json({
      settings,
      token,
      hasLocation: typeof data.latitude === 'number' && typeof data.longitude === 'number',
      routeThisWeek: route ? { bars: route.bars.map((bar) => bar.name) } : null,
    })
  } catch (error) {
    console.error('pincho settings read error:', error)
    res.status(500).json({ error: 'No se pudo cargar el pincho pote.' })
  }
})

companyPinchoRouter.put('/:companyId/pincho-pote', async (req: Request<Params>, res: Response) => {
  try {
    const { companyId } = req.params
    if (!(await ensureCompanyOwner(req, res, companyId))) return
    const settings = sanitizePinchoPote(req.body)
    if (settings.enabled && settings.description.length < 3) {
      res.status(400).json({ error: 'Di qué incluye tu pincho pote (por ejemplo, «Caña + pincho, 2,50 €»).' })
      return
    }
    await adminDb.collection('companies').doc(companyId).update({ pinchoPote: settings, updatedAt: FieldValue.serverTimestamp() })
    forgetPinchoRoutes()
    const token = settings.enabled ? await getOrCreatePinchoToken(companyId) : ''
    res.json({ settings, token })
  } catch (error) {
    console.error('pincho settings save error:', error)
    res.status(500).json({ error: 'No se pudo guardar el pincho pote.' })
  }
})

companyPinchoRouter.post('/:companyId/pincho-pote/new-qr', async (req: Request<Params>, res: Response) => {
  try {
    const { companyId } = req.params
    if (!(await ensureCompanyOwner(req, res, companyId))) return
    res.json({ token: await renewPinchoToken(companyId) })
  } catch (error) {
    console.error('pincho new qr error:', error)
    res.status(500).json({ error: 'No se pudo cambiar el QR.' })
  }
})
