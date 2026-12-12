import http from 'node:http'
import { brotliDecompressSync, gunzipSync } from 'node:zlib'
import express from 'express'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { compressResponses, pickEncoding } from './compressResponses.ts'

const big = { items: Array.from({ length: 200 }, (_, i) => ({ id: i, name: `Restaurante ${i}` })) }
let server: http.Server
let port = 0

function get(path: string, encoding?: string) {
  return new Promise<{ headers: http.IncomingHttpHeaders; body: Buffer }>((resolve) => {
    http.get({ port, path, headers: encoding ? { 'accept-encoding': encoding } : {} }, (res) => {
      const chunks: Buffer[] = []
      res.on('data', (chunk) => chunks.push(chunk))
      res.on('end', () => resolve({ headers: res.headers, body: Buffer.concat(chunks) }))
    })
  })
}

beforeAll(async () => {
  const app = express()
  app.use(compressResponses)
  app.get('/big', (_req, res) => { res.json(big) })
  app.get('/small', (_req, res) => { res.json({ ok: true }) })
  app.get('/html', (_req, res) => { res.send(`<p>${'hola '.repeat(400)}</p>`) })
  server = app.listen(0)
  await new Promise((resolve) => server.once('listening', resolve))
  port = (server.address() as { port: number }).port
})

afterAll(() => { server.close() })

describe('compressResponses', () => {
  it('elige brotli antes que gzip', () => {
    expect(pickEncoding('gzip, deflate, br')).toBe('br')
    expect(pickEncoding('gzip')).toBe('gzip')
    expect(pickEncoding('identity')).toBeNull()
    expect(pickEncoding(undefined)).toBeNull()
  })

  it('comprime el JSON grande con brotli y se puede leer igual', async () => {
    const { headers, body } = await get('/big', 'br')
    expect(headers['content-encoding']).toBe('br')
    expect(headers['content-type']).toContain('application/json')
    expect(JSON.parse(brotliDecompressSync(body).toString())).toEqual(big)
    expect(body.length).toBeLessThan(JSON.stringify(big).length / 3)
  })

  it('comprime HTML con gzip y mantiene el tipo', async () => {
    const { headers, body } = await get('/html', 'gzip')
    expect(headers['content-encoding']).toBe('gzip')
    expect(headers['content-type']).toContain('text/html')
    expect(gunzipSync(body).toString()).toContain('hola hola')
  })

  it('deja sin tocar lo pequeño y a quien no acepta compresión', async () => {
    expect((await get('/small', 'br')).headers['content-encoding']).toBeUndefined()
    const plain = await get('/big')
    expect(plain.headers['content-encoding']).toBeUndefined()
    expect(JSON.parse(plain.body.toString())).toEqual(big)
  })
})
