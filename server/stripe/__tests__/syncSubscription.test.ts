import { beforeEach, describe, expect, it, vi } from 'vitest'

// Avisos de Stripe sobre la suscripción de un local (renovada, impagada,
// cancelada…): solo manda la suscripción que el local tiene ahora.

const { docs, limits } = vi.hoisted(() => ({
  docs: {} as Record<string, Record<string, unknown>>,
  limits: vi.fn(),
}))

vi.mock('../../firebase-admin.ts', () => ({
  adminAuth: {},
  adminDb: {
    collection: (name: string) => ({
      doc: (id: string) => ({
        id,
        get: async () => ({ exists: Boolean(docs[`${name}/${id}`]), data: () => docs[`${name}/${id}`] }),
        set: async (data: Record<string, unknown>) => {
          docs[`${name}/${id}`] = { ...(docs[`${name}/${id}`] ?? {}), ...data }
        },
      }),
      where: (_field: string, _op: string, value: unknown) => ({
        limit: () => ({
          get: async () => {
            const hits = Object.entries(docs)
              .filter(([key, data]) => key.startsWith(`${name}/`) && data.stripeSubscriptionId === value)
              .map(([key]) => ({ id: key.split('/')[1] }))
            return { empty: hits.length === 0, docs: hits }
          },
        }),
      }),
    }),
  },
}))
vi.mock('../config.ts', () => ({
  createStripeClient: () => ({}),
  getAppBaseUrl: () => 'https://adeliareservas.com',
  isStripeConfigured: () => false,
}))
vi.mock('../saasPrices.ts', () => ({ getOrCreateSaasPrice: vi.fn() }))
vi.mock('../../company/enforcePlanLimits.ts', () => ({ applyPlanFeatureLimits: limits }))
vi.mock('../../data/deleteQueryInBatches.ts', () => ({ deleteQueryInBatches: vi.fn() }))

const { syncCompanyFromStripeSubscription } = await import('../saasPlanChanges.ts')

function sub(fields: Record<string, unknown> = {}) {
  return {
    id: 'sub_1',
    status: 'active',
    customer: 'cus_1',
    metadata: { type: 'adelia_saas_plan', companyId: 'local' },
    items: { data: [{ price: { lookup_key: 'premium', recurring: { interval: 'month' } } }] },
    ...fields,
  } as never
}
const company = () => docs['companies/local']!

beforeEach(() => {
  for (const key of Object.keys(docs)) delete docs[key]
  docs['companies/local'] = { planId: 'premium', planBilling: 'monthly', stripeSubscriptionId: 'sub_1' }
  limits.mockReset()
})

describe('suscripción del local', () => {
  it('la baja de su suscripción lo pasa al plan gratis', async () => {
    await syncCompanyFromStripeSubscription(sub({ status: 'canceled' }))
    expect(company().planId).toBe('free')
    expect(limits).toHaveBeenCalledWith('local', 'free')
  })

  it('la baja de una suscripción antigua no le quita el plan de ahora', async () => {
    await syncCompanyFromStripeSubscription(sub({ id: 'sub_old', status: 'canceled' }))
    expect(company()).toMatchObject({ planId: 'premium', stripeSubscriptionId: 'sub_1' })
  })

  it('con el plan de por vida, ningún aviso de suscripción lo toca', async () => {
    docs['companies/local'] = { planId: 'premium', planBilling: 'perpetual', stripeSubscriptionId: 'sub_1' }
    await syncCompanyFromStripeSubscription(sub({ status: 'canceled' }))
    expect(company().planId).toBe('premium')
  })

  it('impagada del todo: pasa a gratis pero guarda la suscripción para poder pagar lo pendiente', async () => {
    await syncCompanyFromStripeSubscription(sub({ status: 'unpaid' }))
    expect(company()).toMatchObject({ planId: 'free', planPaymentState: 'unpaid', stripeSubscriptionId: 'sub_1' })
  })

  it('con un cobro fallido (en reintentos) mantiene el plan y deja el aviso', async () => {
    await syncCompanyFromStripeSubscription(sub({ status: 'past_due' }))
    expect(company()).toMatchObject({ planId: 'premium', planPaymentState: 'past_due' })
  })

  it('baja al final del periodo: sigue con su plan y queda apuntado el cambio a gratis', async () => {
    await syncCompanyFromStripeSubscription(sub({
      cancel_at_period_end: true,
      items: { data: [{ current_period_end: 1_900_000_000, price: { lookup_key: 'premium', recurring: { interval: 'month' } } }] },
    }))
    expect(company()).toMatchObject({ planId: 'premium', pendingPlanId: 'free' })
  })

  it('una suscripción nueva y viva se acepta aunque el aviso llegue antes que el del pago', async () => {
    docs['companies/local'] = { planId: 'free' }
    await syncCompanyFromStripeSubscription(sub({ id: 'sub_new' }))
    expect(company()).toMatchObject({ planId: 'premium', stripeSubscriptionId: 'sub_new' })
  })

  it('una suscripción muerta de un local sin suscripción guardada no hace nada', async () => {
    docs['companies/local'] = { planId: 'free' }
    await syncCompanyFromStripeSubscription(sub({ id: 'sub_x', status: 'canceled' }))
    expect(company()).toEqual({ planId: 'free' })
  })

  it('pasar a anual se apunta', async () => {
    await syncCompanyFromStripeSubscription(sub({
      items: { data: [{ price: { lookup_key: 'premium', recurring: { interval: 'year' } } }] },
    }))
    expect(company()).toMatchObject({ planId: 'premium', planBilling: 'annual' })
  })

  it('una suscripción que no es de Lunelia no toca nada', async () => {
    await syncCompanyFromStripeSubscription(sub({ status: 'canceled', metadata: { type: 'otra', companyId: 'local' } }))
    expect(company().planId).toBe('premium')
  })
})
