import { beforeEach, describe, expect, it, vi } from 'vitest'

// Dar el plan pagado a partir de un pago de Stripe (aviso de Stripe o «volver
// del pago»): cada pago vale una sola vez y solo si sigue en pie.

const { docs, subscriptions, paymentIntents, limits } = vi.hoisted(() => ({
  docs: {} as Record<string, Record<string, unknown>>,
  subscriptions: { retrieve: vi.fn(), cancel: vi.fn() },
  paymentIntents: { retrieve: vi.fn() },
  limits: vi.fn(),
}))

vi.mock('../../firebase-admin.ts', () => ({
  adminDb: {
    collection: (name: string) => ({
      doc: (id: string) => ({
        id,
        get: async () => ({ exists: Boolean(docs[`${name}/${id}`]), data: () => docs[`${name}/${id}`] }),
        set: async (data: Record<string, unknown>) => {
          docs[`${name}/${id}`] = { ...(docs[`${name}/${id}`] ?? {}), ...data }
        },
      }),
    }),
  },
}))
vi.mock('../config.ts', () => ({
  createStripeClient: () => ({ subscriptions, paymentIntents }),
  getAppBaseUrl: () => 'https://adeliareservas.com',
  getStripeSecretKey: () => 'sk_live_x',
  isStripeConfigured: () => true,
}))
vi.mock('../saasPrices.ts', () => ({ getOrCreateSaasPrice: vi.fn(), getOrCreateSpainVatRate: vi.fn() }))
vi.mock('../../billing/ledger.ts', () => ({
  recordStripeLifetimePayment: vi.fn(), recordStripePlanInvoice: vi.fn(), recordStripePlanRefund: vi.fn(),
}))
vi.mock('../saasPlanChanges.ts', () => ({ syncCompanyFromStripeSubscription: vi.fn() }))
vi.mock('../../company/enforcePlanLimits.ts', () => ({ applyPlanFeatureLimits: limits }))
vi.mock('../../email/planPaymentConfirmation.ts', () => ({
  sendPlanPaymentFailedEmail: vi.fn(), sendPlanPaymentReceiptEmail: vi.fn(),
}))

const { handleSaasStripeEvent } = await import('../saasBilling.ts')

function session(fields: Record<string, unknown> = {}) {
  return {
    id: 'cs_1',
    mode: 'subscription',
    status: 'complete',
    payment_status: 'paid',
    amount_total: 0,
    metadata: { type: 'adelia_saas_plan', planId: 'premium', billing: 'monthly', companyId: 'local' },
    customer: 'cus_1',
    subscription: 'sub_1',
    ...fields,
  }
}
const completed = (data: Record<string, unknown>) => handleSaasStripeEvent({
  id: 'evt', type: 'checkout.session.completed', livemode: true, data: { object: data },
} as never)
const company = () => docs['companies/local']!

beforeEach(() => {
  for (const key of Object.keys(docs)) delete docs[key]
  docs['companies/local'] = { planId: 'free' }
  subscriptions.retrieve.mockReset().mockResolvedValue({ status: 'active' })
  subscriptions.cancel.mockReset()
  paymentIntents.retrieve.mockReset().mockResolvedValue({ latest_charge: { refunded: false } })
  limits.mockReset()
})

describe('suscripción mensual o anual', () => {
  it('un pago bueno da el plan y apunta la suscripción', async () => {
    await completed(session())
    expect(company()).toMatchObject({ planId: 'premium', planBilling: 'monthly', stripeSubscriptionId: 'sub_1' })
    expect(limits).toHaveBeenCalledWith('local', 'premium')
  })

  it('un pago sin cobrar todavía no da el plan', async () => {
    await completed(session({ payment_status: 'unpaid' }))
    expect(company().planId).toBe('free')
  })

  it('un pago de otro tipo (no es un plan de Lunelia) no toca nada', async () => {
    await completed(session({ metadata: { type: 'otra_cosa', planId: 'premium', companyId: 'local' } }))
    expect(company().planId).toBe('free')
  })

  it('un pago de una suscripción ya cancelada no da el plan', async () => {
    subscriptions.retrieve.mockResolvedValue({ status: 'canceled' })
    await completed(session())
    expect(company().planId).toBe('free')
  })

  it('volver a mandar un pago ya aplicado no reactiva el plan ni cancela la suscripción de ahora', async () => {
    await completed(session())
    // Más tarde cambió de suscripción (sub_2) y el pago antiguo vuelve a llegar.
    docs['companies/local'] = { ...company(), planId: 'basic', stripeSubscriptionId: 'sub_2' }
    await completed(session())
    expect(company()).toMatchObject({ planId: 'basic', stripeSubscriptionId: 'sub_2' })
    expect(subscriptions.cancel).not.toHaveBeenCalled()
  })

  it('si Stripe no responde al leer la suscripción, falla para que el aviso se reintente', async () => {
    subscriptions.retrieve.mockRejectedValue(new Error('timeout'))
    await expect(completed(session())).rejects.toThrow('timeout')
    expect(company().planId).toBe('free')
  })

  it('al pasar a una suscripción nueva cancela la anterior', async () => {
    docs['companies/local'] = { planId: 'basic', stripeSubscriptionId: 'sub_old' }
    await completed(session())
    expect(subscriptions.cancel).toHaveBeenCalledWith('sub_old', { prorate: true })
  })
})

describe('pago único (de por vida)', () => {
  const lifetime = (fields: Record<string, unknown> = {}) => session({
    mode: 'payment',
    subscription: null,
    payment_intent: 'pi_1',
    metadata: { type: 'adelia_saas_plan', planId: 'premium', billing: 'perpetual', companyId: 'local' },
    ...fields,
  })

  it('da el plan para siempre', async () => {
    await completed(lifetime())
    expect(company()).toMatchObject({ planId: 'premium', planBilling: 'perpetual', lifetimeOrderId: 'pi_1' })
  })

  it('un pago único ya devuelto no vuelve a dar el plan', async () => {
    paymentIntents.retrieve.mockResolvedValue({ latest_charge: { refunded: true } })
    await completed(lifetime())
    expect(company().planId).toBe('free')
  })
})
