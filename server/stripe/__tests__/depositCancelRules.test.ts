import { describe, expect, it, vi } from 'vitest'

vi.mock('../../firebase-admin.ts', () => ({ adminDb: {} }))
vi.mock('../config.ts', () => ({ createStripeClient: () => ({}) }))
vi.mock('../../data/companyOps.ts', () => ({ readCompanyOps: async () => ({}) }))

const { shouldCaptureDepositOnCancellation } = await import('../deposits.ts')

describe('cobrar la fianza al cancelar', () => {
  const start = new Date('2027-02-10T20:00:00Z')

  it('sin plazo propio vale el de 24 h que ve el cliente', () => {
    expect(shouldCaptureDepositOnCancellation(start, null, new Date('2027-02-08T20:00:00Z'))).toBe(false)
    expect(shouldCaptureDepositOnCancellation(start, undefined, new Date('2027-02-10T08:00:00Z'))).toBe(true)
  })

  it('respeta el plazo del local', () => {
    expect(shouldCaptureDepositOnCancellation(start, 48, new Date('2027-02-09T08:00:00Z'))).toBe(true)
    expect(shouldCaptureDepositOnCancellation(start, 2, new Date('2027-02-10T16:00:00Z'))).toBe(false)
  })

  it('después de la hora se cobra', () => {
    expect(shouldCaptureDepositOnCancellation(start, 24, new Date('2027-02-10T21:00:00Z'))).toBe(true)
  })
})
