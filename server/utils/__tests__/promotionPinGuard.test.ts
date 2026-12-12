import { describe, expect, it, vi } from 'vitest'

vi.mock('../../notifications/companyNotifications.ts', () => ({
  createCompanyNotification: vi.fn(async () => true),
}))
vi.mock('../../firebase-admin.ts', () => ({ adminDb: {}, adminAuth: {}, canUseAdminSdk: false }))

const { createCompanyNotification } = await import('../../notifications/companyNotifications.ts')
const { WRONG_PIN_LOCK, WRONG_PIN_ROTATE, isPromotionPinLocked, recordWrongPromotionPin } = await import('../companyPromotionPin.ts')

/** Base de datos en memoria con lo justo: documentos, get/set/delete y transacciones. */
function fakeCompany() {
  const docs = new Map<string, Record<string, unknown>>()
  const firestore = {
    runTransaction: async (fn: (tx: unknown) => Promise<unknown>) => fn({
      get: async (ref: { path: string }) => snap(ref.path),
      set: (ref: { path: string }, data: Record<string, unknown>, opts?: { merge?: boolean }) => {
        docs.set(ref.path, opts?.merge ? { ...(docs.get(ref.path) ?? {}), ...data } : data)
      },
    }),
  }
  const snap = (path: string) => ({ exists: docs.has(path), data: () => docs.get(path) })
  const docRef = (path: string): Record<string, unknown> => ({
    path,
    id: path.split('/').pop(),
    firestore,
    get: async () => snap(path),
    delete: async () => { docs.delete(path) },
    collection: (name: string) => ({ doc: (id: string) => docRef(`${path}/${name}/${id}`) }),
  })
  docs.set('companies/c1/private/promotionPin', { code: '1234', rotation: 'manual', nextRotationAt: null, lastRotatedAt: null, updatedAt: null })
  return { ref: docRef('companies/c1') as never, docs }
}

describe('PIN de un local contra fuerza bruta', () => {
  it('cambia el PIN y avisa a los 30 fallos, y bloquea a los 60', async () => {
    const { ref, docs } = fakeCompany()
    for (let i = 1; i < WRONG_PIN_ROTATE; i += 1) {
      expect((await recordWrongPromotionPin(ref)).rotated).toBe(false)
    }
    expect((await recordWrongPromotionPin(ref)).rotated).toBe(true)
    expect(docs.get('companies/c1/private/promotionPin')?.code).not.toBe('1234')
    expect(createCompanyNotification).toHaveBeenCalledTimes(1)
    expect(await isPromotionPinLocked(ref)).toBe(false)

    for (let i = WRONG_PIN_ROTATE; i < WRONG_PIN_LOCK; i += 1) await recordWrongPromotionPin(ref)
    expect(await isPromotionPinLocked(ref)).toBe(true)
  })

  it('el bloqueo se quita cuando el dueño pone un PIN nuevo (se borra el recuento)', async () => {
    const { ref, docs } = fakeCompany()
    for (let i = 0; i < WRONG_PIN_LOCK; i += 1) await recordWrongPromotionPin(ref)
    expect(await isPromotionPinLocked(ref)).toBe(true)
    docs.delete('companies/c1/private/promotionPinGuard')
    expect(await isPromotionPinLocked(ref)).toBe(false)
  })
})
