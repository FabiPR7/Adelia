import { beforeEach, describe, expect, it, vi } from 'vitest'

const state = { used: false, claimed: false, status: 'requires_capture', companyId: 'c1' }
const cancel = vi.fn(async () => ({}))

vi.mock('../../firebase-admin.ts', () => ({
  adminDb: {
    collection: () => ({
      where: () => ({ limit: () => ({ get: async () => ({ empty: !state.used }) }) }),
      doc: () => ({ get: async () => ({ exists: state.claimed }) }),
    }),
  },
}))
vi.mock('../config.ts', () => ({
  createStripeClient: () => ({
    paymentIntents: {
      retrieve: async () => ({ status: state.status, metadata: { companyId: state.companyId } }),
      cancel,
    },
  }),
}))
vi.mock('../../data/companyOps.ts', () => ({ readCompanyOps: async () => ({}) }))

const { releaseUnusedDepositPaymentIntent } = await import('../deposits.ts')
const input = { paymentIntentId: 'pi_1234567890', connectedAccountId: 'acct_x', companyId: 'c1' }

describe('fianza autorizada de una reserva que no se creó', () => {
  beforeEach(() => {
    Object.assign(state, { used: false, claimed: false, status: 'requires_capture', companyId: 'c1' })
    cancel.mockClear()
  })

  it('se anula si no respalda ninguna reserva', async () => {
    expect(await releaseUnusedDepositPaymentIntent(input)).toBe(true)
    expect(cancel).toHaveBeenCalledOnce()
  })

  it('no se toca si ya es de otra reserva, de otro local o no está retenida', async () => {
    state.used = true
    expect(await releaseUnusedDepositPaymentIntent(input)).toBe(false)
    state.used = false
    // Otra petición la acaba de apuntar para su reserva: tampoco se anula.
    state.claimed = true
    expect(await releaseUnusedDepositPaymentIntent(input)).toBe(false)
    state.claimed = false
    state.companyId = 'otro'
    expect(await releaseUnusedDepositPaymentIntent(input)).toBe(false)
    state.companyId = 'c1'
    state.status = 'succeeded'
    expect(await releaseUnusedDepositPaymentIntent(input)).toBe(false)
    expect(await releaseUnusedDepositPaymentIntent({ ...input, paymentIntentId: 'basura' })).toBe(false)
    expect(cancel).not.toHaveBeenCalled()
  })
})
