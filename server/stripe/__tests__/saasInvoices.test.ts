import { beforeEach, describe, expect, it, vi } from 'vitest'

// Facturas de los planes: cobro bueno, cobro fallido y el libro de cobros.

const { docs, ledger, failedEmail } = vi.hoisted(() => ({
  docs: {} as Record<string, Record<string, unknown>>,
  ledger: { invoice: vi.fn(), lifetime: vi.fn(), refund: vi.fn() },
  failedEmail: vi.fn(),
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
        delete: async () => { delete docs[`${name}/${id}`] },
      }),
      where: () => ({ limit: () => ({ get: async () => ({ empty: true, docs: [] }) }) }),
    }),
    runTransaction: async (fn: (tx: unknown) => Promise<boolean>) => fn({
      get: async (ref: { get: () => Promise<unknown> }) => ref.get(),
      set: (ref: { set: (data: Record<string, unknown>) => void }, data: Record<string, unknown>) => ref.set(data),
    }),
  },
}))
vi.mock('../config.ts', () => ({
  createStripeClient: () => ({ billingPortal: { sessions: { create: async () => ({ url: 'https://portal' }) } } }),
  getAppBaseUrl: () => 'https://adeliareservas.com',
  getStripeSecretKey: () => 'sk_live_x',
  isStripeConfigured: () => true,
}))
vi.mock('../saasPrices.ts', () => ({ getOrCreateSaasPrice: vi.fn(), getOrCreateSpainVatRate: vi.fn() }))
vi.mock('../../billing/ledger.ts', () => ({
  recordStripePlanInvoice: ledger.invoice,
  recordStripeLifetimePayment: ledger.lifetime,
  recordStripePlanRefund: ledger.refund,
}))
vi.mock('../saasPlanChanges.ts', () => ({ syncCompanyFromStripeSubscription: vi.fn() }))
vi.mock('../../company/enforcePlanLimits.ts', () => ({ applyPlanFeatureLimits: vi.fn() }))
vi.mock('../../email/planPaymentConfirmation.ts', () => ({
  sendPlanPaymentFailedEmail: failedEmail, sendPlanPaymentReceiptEmail: vi.fn(),
}))
vi.mock('../../email/config.ts', () => ({ isValidClientEmail: (to: string) => to.includes('@') }))

const { handleSaasStripeEvent } = await import('../saasBilling.ts')

function invoice(fields: Record<string, unknown> = {}) {
  return {
    id: 'in_1',
    status: 'paid',
    amount_paid: 3000,
    amount_due: 3000,
    currency: 'eur',
    customer: 'cus_1',
    customer_email: 'local@ejemplo.es',
    parent: { subscription_details: { subscription: 'sub_1', metadata: { companyId: 'local', planId: 'premium' } } },
    subscription_details: { metadata: { companyId: 'local', planId: 'premium' } },
    lines: { data: [] },
    metadata: {},
    ...fields,
  }
}
const send = (type: string, object: unknown) => handleSaasStripeEvent({ id: 'evt', type, livemode: true, data: { object } } as never)
const company = () => docs['companies/local']!

beforeEach(() => {
  for (const key of Object.keys(docs)) delete docs[key]
  docs['companies/local'] = { name: 'Carolina', planId: 'premium', planBilling: 'monthly', stripeSubscriptionId: 'sub_1' }
  for (const fn of Object.values(ledger)) fn.mockReset()
  failedEmail.mockReset()
})

describe('cobro fallido', () => {
  it('de su suscripción: lo marca en impago y le escribe una sola vez por factura', async () => {
    await send('invoice.payment_failed', invoice({ status: 'open' }))
    await send('invoice.payment_failed', invoice({ status: 'open' }))
    expect(company().planPaymentState).toBe('past_due')
    expect(failedEmail).toHaveBeenCalledTimes(1)
  })

  it('de una suscripción antigua: no toca al local ni le escribe', async () => {
    docs['companies/local']!.stripeSubscriptionId = 'sub_nueva'
    await send('invoice.payment_failed', invoice({ status: 'open' }))
    expect(company().planPaymentState).toBeUndefined()
    expect(failedEmail).not.toHaveBeenCalled()
  })

  it('con el plan de por vida: un cobro fallido de la suscripción de antes no lo toca', async () => {
    docs['companies/local'] = { planId: 'premium', planBilling: 'perpetual' }
    await send('invoice.payment_failed', invoice({ status: 'open' }))
    expect(company().planPaymentState).toBeUndefined()
  })

  it('de un local que ya no existe: no crea nada', async () => {
    delete docs['companies/local']
    await send('invoice.payment_failed', invoice({ status: 'open' }))
    expect(docs['companies/local']).toBeUndefined()
  })
})

describe('cobro bueno', () => {
  it('quita el aviso de impago', async () => {
    docs['companies/local']!.planPaymentState = 'past_due'
    await send('invoice.paid', invoice())
    expect(company().planPaymentState).not.toBe('past_due')
    expect(company().planLastPaidAt).toBeDefined()
    expect(ledger.invoice).toHaveBeenCalledTimes(1)
  })

  it('el de una suscripción antigua no borra el aviso de la de ahora', async () => {
    docs['companies/local'] = { ...company(), stripeSubscriptionId: 'sub_nueva', planPaymentState: 'past_due' }
    await send('invoice.paid', invoice())
    expect(company().planPaymentState).toBe('past_due')
  })
})

describe('libro de cobros', () => {
  it('la factura del pago de por vida no se apunta otra vez (ya va como pago)', async () => {
    await send('invoice.paid', invoice({ parent: null, subscription_details: undefined, metadata: { billing: 'perpetual', planId: 'premium', companyId: 'local' } }))
    expect(ledger.invoice).not.toHaveBeenCalled()
  })

  it('el pago de por vida se apunta una vez, como pago', async () => {
    await send('checkout.session.completed', {
      id: 'cs_1', mode: 'payment', status: 'complete', payment_status: 'paid', amount_total: 0,
      payment_intent: 'pi_1', metadata: { type: 'adelia_saas_plan', planId: 'premium', billing: 'perpetual', companyId: 'nadie' },
    })
    expect(ledger.lifetime).toHaveBeenCalledTimes(1)
  })
})
