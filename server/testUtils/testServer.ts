import { once } from 'node:events'
import type { AddressInfo } from 'node:net'
import express, { type Express } from 'express'

/** Arranca un servidor de prueba en un puerto libre y devuelve cómo llamarlo. */
export async function startTestServer(mount: (app: Express) => void) {
  const app = express()
  app.use(express.json())
  mount(app)
  const server = app.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const { port } = server.address() as AddressInfo
  const base = `http://127.0.0.1:${port}`
  async function call(method: string, path: string, options: { body?: unknown; headers?: Record<string, string> } = {}) {
    const response = await fetch(`${base}${path}`, {
      method,
      headers: { 'Content-Type': 'application/json', ...(options.headers ?? {}) },
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
    })
    const data = await response.json().catch(() => ({})) as Record<string, any>
    return { status: response.status, data }
  }
  return { call, close: () => new Promise<void>((done) => server.close(() => done())) }
}
