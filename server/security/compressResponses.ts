import { brotliCompressSync, constants as zlibConstants, gzipSync } from 'node:zlib'
import type { NextFunction, Request, Response } from 'express'

/**
 * Comprime las respuestas de la API (JSON y páginas HTML) con brotli o gzip.
 * Firebase Hosting no comprime lo que llega de la función: la lista de Buscar
 * viajaba en 67 KB cuando comprimida son unos 12 KB.
 * Sin dependencias: usa zlib de Node y solo toca cuerpos de más de 1 KB.
 */
const MIN_BYTES = 1024

export function pickEncoding(acceptEncoding: string | undefined): 'br' | 'gzip' | null {
  const value = (acceptEncoding ?? '').toLowerCase()
  if (/\bbr\b/.test(value)) return 'br'
  if (/\bgzip\b/.test(value)) return 'gzip'
  return null
}

export function compressResponses(req: Request, res: Response, next: NextFunction) {
  const encoding = pickEncoding(req.headers['accept-encoding'])
  const originalSend = res.send.bind(res)

  res.send = ((body?: unknown) => {
    res.vary('Accept-Encoding')
    const isText = typeof body === 'string'
    if (
      !encoding
      || req.method === 'HEAD'
      || res.getHeader('Content-Encoding')
      || res.statusCode === 204
      || res.statusCode === 304
      || !(isText || Buffer.isBuffer(body))
    ) {
      return originalSend(body as never)
    }
    const raw = isText ? Buffer.from(body as string, 'utf8') : (body as Buffer)
    if (raw.length < MIN_BYTES) return originalSend(body as never)
    // Mismo tipo que pondría Express al mandar texto.
    if (isText && !res.getHeader('Content-Type')) res.type('html')
    const packed = encoding === 'br'
      ? brotliCompressSync(raw, {
        params: {
          [zlibConstants.BROTLI_PARAM_QUALITY]: 5,
          [zlibConstants.BROTLI_PARAM_SIZE_HINT]: raw.length,
        },
      })
      : gzipSync(raw, { level: 6 })
    res.setHeader('Content-Encoding', encoding)
    res.removeHeader('Content-Length')
    return originalSend(packed)
  }) as Response['send']

  next()
}
