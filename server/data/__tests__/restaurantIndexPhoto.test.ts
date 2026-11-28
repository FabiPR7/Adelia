import { describe, expect, it, vi } from 'vitest'

vi.mock('../../firebase-admin.ts', () => ({ adminDb: { collection: () => ({ doc: () => ({}) }) } }))

const { buildRestaurantIndexPayload } = await import('../restaurantIndex.ts')

describe('foto del local en las búsquedas', () => {
  it('sale la marcada como principal (★), no la primera subida', () => {
    const payload = buildRestaurantIndexPayload('c1', { name: 'Carol', photos: ['a.jpg', 'b.jpg', 'c.jpg'], mainPhotoIndex: 2 })
    expect(payload.photoUrl).toBe('c.jpg')
  })

  it('un número raro no rompe: sale la primera, y sin fotos, el logo', () => {
    expect(buildRestaurantIndexPayload('c1', { name: 'Carol', photos: ['a.jpg'], mainPhotoIndex: 7 }).photoUrl).toBe('a.jpg')
    expect(buildRestaurantIndexPayload('c1', { name: 'Carol', photos: [], logoUrl: 'logo.png' }).photoUrl).toBe('logo.png')
  })
})
