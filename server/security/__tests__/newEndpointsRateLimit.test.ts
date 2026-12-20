import { describe, expect, it, vi } from 'vitest'
import type { Request } from 'express'

vi.mock('../../firebase-admin.ts', () => ({ adminDb: {}, canUseAdminSdk: false }))

const { bucketFor } = await import('../rateLimit.ts')

function req(method: string, url: string): Request {
  return { method, originalUrl: url, path: url, headers: { authorization: 'Bearer x' }, ip: '1.2.3.4', socket: {} } as unknown as Request
}

describe('límites de uso de las llamadas nuevas', () => {
  it('apuntar visitas de la ruta tiene un tope estricto y compartido', () => {
    expect(bucketFor(req('POST', '/api/customer/pincho/checkin'))).toMatchObject({ name: 'pinchoCheckin', max: 20, distributed: true, failClosed: true })
  })

  it('las acciones del panel que mandan avisos o correos tienen tope', () => {
    for (const url of ['/api/company/bar/today-offer', '/api/company/bar/menu-setup', '/api/company/bar/pincho-pote', '/api/company/bar/pincho-pote/new-qr']) {
      expect(bucketFor(req('PUT', url)).name).toBe('panelExtras')
      expect(bucketFor(req('POST', url)).name).toBe('panelExtras')
    }
    // Leer no cuenta para ese tope.
    expect(bucketFor(req('GET', '/api/company/bar/today-offer')).name).toBe('api')
  })

  it('la ruta pública de la semana va con las demás lecturas públicas', () => {
    expect(bucketFor(req('GET', '/api/public/pincho/routes')).name).toBe('publicRead')
  })
})
