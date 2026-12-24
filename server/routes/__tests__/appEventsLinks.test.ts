import { describe, expect, it, vi } from 'vitest'

vi.mock('../../firebase-admin.ts', () => ({ adminDb: {}, adminAuth: {}, projectId: 'prueba', databaseId: 'adelia', apiKey: '', canUseAdminSdk: false, hasServiceAccount: false, isCloudRuntime: false, serviceAccountPath: '' }))

const { parseEvent, LINK_KINDS } = await import('../appEvents.ts')

describe('contadores de enlaces (Google, Instagram, WhatsApp…)', () => {
  it('cuenta las visitas y reservas que llegan por un enlace conocido', () => {
    for (const kind of LINK_KINDS) {
      expect(parseEvent({ type: 'link_visit', companyId: 'bar1', entityKind: kind })).toMatchObject({ type: 'link_visit', entityKind: kind })
      expect(parseEvent({ type: 'reservation_from_link', companyId: 'bar1', entityKind: kind })).toMatchObject({ entityKind: kind })
    }
  })

  it('rechaza orígenes inventados (no se pueden crear contadores a voluntad)', () => {
    expect(parseEvent({ type: 'link_visit', companyId: 'bar1', entityKind: 'tiktok' })).toBeNull()
    expect(parseEvent({ type: 'link_visit', companyId: 'bar1', entityKind: '__proto__' })).toBeNull()
    expect(parseEvent({ type: 'link_visit', companyId: 'bar1', entityKind: 'google.total' })).toBeNull()
    expect(parseEvent({ type: 'link_visit', companyId: '../x', entityKind: 'google' })).toBeNull()
    expect(parseEvent({ type: 'link_visit', companyId: 'bar1' })).toBeNull()
  })
})

describe('contadores de las zonas de Compite', () => {
  it('cuenta las zonas conocidas y deja la búsqueda normal como estaba', () => {
    expect(parseEvent({ type: 'search_impression', companyId: 'bar1', entityKind: 'compite_city' })).toMatchObject({ entityKind: 'compite_city' })
    expect(parseEvent({ type: 'search_click', companyId: 'bar1' })).toMatchObject({ type: 'search_click', entityKind: '' })
  })

  it('una zona inventada no crea contadores nuevos', () => {
    for (const entityKind of ['compite_x', '__proto__', 'a.b.c', 'constructor']) {
      expect(parseEvent({ type: 'search_impression', companyId: 'bar1', entityKind })).toMatchObject({ entityKind: '' })
    }
  })
})
