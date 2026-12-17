import { Router, type Request, type Response } from 'express'
import { adminDb } from '../firebase-admin.ts'
import { RequestAuthError, verifyCompanyAccount } from '../auth/verifyRequest.ts'
import {
  applyDuePendingPlan,
  CompanyDeletionBlockedError,
  deleteCompanyAccount,
  readCompanyBillingStatus,
  billingAppUrl,
} from '../stripe/saasPlanChanges.ts'
import {
  confirmSaasCheckoutForCompany,
  createSaasBillingPortalSession,
  createSaasCheckoutSession,
  SaasCheckoutBlockedError,
} from '../stripe/saasBilling.ts'
import { parseSaasBillingPeriod, parseSaasCheckoutPlanId } from '../stripe/saasCatalog.ts'
import { isAllowedOrigin } from '../security/origins.ts'

const router = Router()

router.get('/billing/status', async (req: Request, res: Response) => {
  try {
    const account = await verifyCompanyAccount(req)
    await applyDuePendingPlan(account.companyId)
    res.json(await readCompanyBillingStatus(account.companyId))
  } catch (error) {
    const message = error instanceof Error ? error.message : 'No autorizado.'
    res.status(message.includes('sesión') || message.includes('autorizado') ? 401 : 500).json({ error: message })
  }
})

function billingErrorStatus(error: unknown, fallback = 500): number {
  if (error instanceof SaasCheckoutBlockedError) return 409
  const message = error instanceof Error ? error.message : ''
  return message.includes('sesión') || message.includes('autorizado') ? 401 : fallback
}

/** Al local, solo mensajes nuestros: los errores de Stripe llegan en inglés y con detalles técnicos. */
function billingErrorMessage(error: unknown, fallback: string): string {
  if (error instanceof SaasCheckoutBlockedError || error instanceof RequestAuthError) {
    return error.message
  }
  const message = error instanceof Error ? error.message : ''
  return message.includes('sesión') || message.includes('autorizado') ? message : fallback
}

function requestOrigin(req: Request): string | undefined {
  const origin = typeof req.headers.origin === 'string' ? req.headers.origin : ''
  return origin && isAllowedOrigin(origin) ? origin : undefined
}

// Pagar un plan con Stripe: Sala o Local, mensual o anual, o Local de por vida.
router.post('/billing/checkout', async (req: Request, res: Response) => {
  try {
    const account = await verifyCompanyAccount(req)
    const planId = parseSaasCheckoutPlanId(req.body?.planId)
    const period = parseSaasBillingPeriod(req.body?.period) ?? 'monthly'
    if (!planId) {
      res.status(400).json({ error: 'Elige Sala o Local.' })
      return
    }
    const result = await createSaasCheckoutSession({
      planId,
      period,
      companyId: account.companyId,
      appUrl: billingAppUrl(requestOrigin(req)),
      returnTo: req.body?.returnTo === 'plans' ? 'plans' : 'panel',
    })
    res.json(result)
  } catch (error) {
    console.error('Plan checkout error:', error)
    res.status(billingErrorStatus(error)).json({
      error: billingErrorMessage(error, 'No se pudo abrir el pago. Inténtalo de nuevo en un momento.'),
    })
  }
})

// Al volver del pago: se comprueba en Stripe y se activa el plan sin esperar al aviso.
router.post('/billing/confirm', async (req: Request, res: Response) => {
  try {
    const account = await verifyCompanyAccount(req)
    const sessionId = typeof req.body?.sessionId === 'string' ? req.body.sessionId.trim() : ''
    res.json(await confirmSaasCheckoutForCompany(account.companyId, sessionId))
  } catch (error) {
    console.error('Plan confirm error:', error)
    res.status(billingErrorStatus(error)).json({
      error: billingErrorMessage(error, 'No se pudo confirmar el pago. Inténtalo de nuevo en un momento.'),
    })
  }
})

// Portal de Stripe: cambiar de plan o periodo, tarjeta, facturas y baja.
router.post('/billing/portal', async (req: Request, res: Response) => {
  try {
    const account = await verifyCompanyAccount(req)
    const url = await createSaasBillingPortalSession(account.companyId, billingAppUrl(requestOrigin(req)))
    res.json({ url })
  } catch (error) {
    console.error('Plan portal error:', error)
    res.status(billingErrorStatus(error)).json({
      error: billingErrorMessage(error, 'No se pudo abrir la gestión del plan. Inténtalo de nuevo en un momento.'),
    })
  }
})

// Rutas antiguas: el cambio y la baja se hacen en el portal de Stripe.
router.post('/billing/change', async (req: Request, res: Response) => {
  try {
    await verifyCompanyAccount(req)
    res.status(410).json({ error: 'Para cambiar de plan usa «Gestionar mi plan».' })
  } catch (error) {
    res.status(billingErrorStatus(error, 410)).json({ error: error instanceof Error ? error.message : 'No autorizado.' })
  }
})

router.post('/billing/cancel-pending', async (req: Request, res: Response) => {
  try {
    await verifyCompanyAccount(req)
    res.status(410).json({ error: 'La baja se gestiona en «Gestionar mi plan».' })
  } catch (error) {
    res.status(billingErrorStatus(error, 410)).json({ error: error instanceof Error ? error.message : 'No autorizado.' })
  }
})

router.post('/account/delete', async (req: Request, res: Response) => {
  try {
    const account = await verifyCompanyAccount(req)
    const confirm = typeof req.body?.confirmName === 'string' ? req.body.confirmName.trim() : ''
    const companySnap = await adminDb.collection('companies').doc(account.companyId).get()
    const name = typeof companySnap.data()?.name === 'string' ? companySnap.data()!.name.trim() : ''
    if (!name || confirm.localeCompare(name, 'es', { sensitivity: 'accent' }) !== 0) {
      res.status(400).json({ error: 'Escribe el nombre exacto del restaurante para confirmar.' })
      return
    }
    await deleteCompanyAccount(account.companyId)
    res.json({ success: true })
  } catch (error) {
    if (error instanceof CompanyDeletionBlockedError) {
      res.status(409).json({ error: error.message })
      return
    }
    if (error instanceof RequestAuthError) {
      res.status(401).json({ error: error.message })
      return
    }
    console.error('Delete company account error:', error)
    const message = error instanceof Error ? error.message : 'No se pudo eliminar la cuenta.'
    res.status(500).json({ error: message })
  }
})

export default router
