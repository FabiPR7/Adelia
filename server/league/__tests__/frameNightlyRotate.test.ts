import { describe, expect, it, vi } from 'vitest'

const fakeRef: Record<string, unknown> = {}
fakeRef.doc = () => fakeRef
fakeRef.collection = () => fakeRef
vi.mock('../../firebase-admin.ts', () => ({ adminDb: fakeRef, adminAuth: {}, canUseAdminSdk: false }))
const { rotateFromCursor } = await import('../frameNightly.ts')

const docs = ['a', 'b', 'c', 'd'].map((id) => ({ id }))

describe('tarea nocturna por tandas', () => {
  it('sin punto guardado empieza por el principio', () => {
    expect(rotateFromCursor(docs, '').map((doc) => doc.id)).toEqual(['a', 'b', 'c', 'd'])
  })
  it('sigue después del último local repasado y luego da la vuelta', () => {
    expect(rotateFromCursor(docs, 'b').map((doc) => doc.id)).toEqual(['c', 'd', 'a', 'b'])
  })
  it('si el último ya era el final, vuelve a empezar', () => {
    expect(rotateFromCursor(docs, 'd').map((doc) => doc.id)).toEqual(['a', 'b', 'c', 'd'])
  })
})
