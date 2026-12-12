import type { AddressInfo } from 'node:net'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createApp } from '../createApp.ts'

let server: ReturnType<ReturnType<typeof createApp>['listen']>
let base = ''

beforeAll(async () => {
  server = createApp().listen(0)
  await new Promise((resolve) => server.once('listening', resolve))
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
})
afterAll(() => { server.close() })

describe('entrada de la API', () => {
  it('rechaza envíos de más de 256 KB con 413', async () => {
    const res = await fetch(`${base}/api/public/client-errors`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: 'a'.repeat(300 * 1024) }),
    })
    expect(res.status).toBe(413)
  })

  it('deja pasar un envío normal', async () => {
    const res = await fetch(`${base}/api/public/client-errors`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: 'prueba' }),
    })
    expect(res.status).toBe(204)
  })

  it('otra web recibe 403, no un error interno', async () => {
    const res = await fetch(`${base}/api/health`, { headers: { Origin: 'https://evil.example' } })
    expect(res.status).toBe(403)
  })

  it('la propia web sigue funcionando', async () => {
    const res = await fetch(`${base}/api/health`, { headers: { Origin: 'https://adeliareservas.com' } })
    expect(res.status).toBe(200)
  })
})
