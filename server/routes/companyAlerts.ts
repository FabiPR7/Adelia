import { Router, type Request, type Response } from 'express'
import { verifyCompanyAccount } from '../auth/verifyRequest.ts'
import {
  isAlertDeviceRegistered,
  isValidDeviceToken,
  readCompanyAlertSettings,
  registerAlertDevice,
  removeAlertDevice,
  saveCompanyAlertSettings,
  sendTestPush,
} from '../notifications/companyAlerts.ts'

/** Ajustes → Avisos del panel: correo por reserva y avisos en este dispositivo. */
const router = Router()

type Account = Awaited<ReturnType<typeof verifyCompanyAccount>>

function withAccount(fallback: string, handler: (req: Request, res: Response, account: Account) => Promise<void>) {
  return async (req: Request, res: Response) => {
    let account: Account
    try {
      account = await verifyCompanyAccount(req)
    } catch (error) {
      res.status(401).json({ error: error instanceof Error ? error.message : 'Debes iniciar sesión.' })
      return
    }
    try {
      await handler(req, res, account)
    } catch (error) {
      console.error('company alerts error:', error)
      res.status(500).json({ error: fallback })
    }
  }
}

function readToken(req: Request, res: Response): string | null {
  const token: unknown = req.body?.token
  if (isValidDeviceToken(token)) return token
  res.status(400).json({ error: 'No se ha podido reconocer este dispositivo.' })
  return null
}

router.get('/alerts', withAccount('No se pudieron cargar los avisos.', async (_req, res, account) => {
  res.json(await readCompanyAlertSettings(account.companyId))
}))

router.put('/alerts', withAccount('No se pudo guardar.', async (req, res, account) => {
  const emailEnabled: unknown = req.body?.emailEnabled
  const monthlySummaryEnabled: unknown = req.body?.monthlySummaryEnabled
  const patch: { emailEnabled?: boolean; monthlySummaryEnabled?: boolean } = {}
  if (typeof emailEnabled === 'boolean') patch.emailEnabled = emailEnabled
  if (typeof monthlySummaryEnabled === 'boolean') patch.monthlySummaryEnabled = monthlySummaryEnabled
  if (Object.keys(patch).length === 0) {
    res.status(400).json({ error: 'Elige si quieres recibir correos o no.' })
    return
  }
  await saveCompanyAlertSettings(account.companyId, patch)
  res.json(patch)
}))

router.post('/alerts/device', withAccount('No se pudieron activar los avisos.', async (req, res, account) => {
  const token = readToken(req, res)
  if (!token) return
  await registerAlertDevice(account.companyId, account.uid, token)
  res.json({ ok: true })
}))

router.post('/alerts/device/status', withAccount('No se pudo comprobar este dispositivo.', async (req, res, account) => {
  const token = readToken(req, res)
  if (!token) return
  res.json({ registered: await isAlertDeviceRegistered(account.companyId, token) })
}))

router.post('/alerts/device/remove', withAccount('No se pudieron apagar los avisos.', async (req, res, account) => {
  const token = readToken(req, res)
  if (!token) return
  await removeAlertDevice(account.companyId, token)
  res.json({ ok: true })
}))

router.post('/alerts/test', withAccount('No se pudo enviar el aviso de prueba.', async (req, res, account) => {
  const token = readToken(req, res)
  if (!token) return
  if (!(await sendTestPush(account.companyId, token))) {
    res.status(409).json({ error: 'El aviso no ha salido. Apaga los avisos y vuelve a activarlos.' })
    return
  }
  res.json({ ok: true })
}))

export default router
