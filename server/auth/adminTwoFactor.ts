/**
 * Segundo paso del administrador: un código de 6 cifras de una app del móvil
 * (Google Authenticator, Microsoft Authenticator…) que cambia cada 30 segundos.
 *
 * Firebase solo lo trae con «Identity Platform»; aquí va hecho a mano con el
 * estándar TOTP (RFC 6238). Al meter bien el código, el servidor marca ESA
 * sesión (`admin2fa` = hora de inicio de sesión del token). El servidor y las
 * reglas de la base de datos solo tratan como admin a un token con esa marca:
 * con la contraseña sola ya no se entra al admin.
 */
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto'
import type { DecodedIdToken } from 'firebase-admin/auth'

const BASE32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'
const STEP_SECONDS = 30
const DIGITS = 6

export function base32Encode(buffer: Buffer): string {
  let bits = 0
  let value = 0
  let out = ''
  for (const byte of buffer) {
    value = (value << 8) | byte
    bits += 8
    while (bits >= 5) {
      out += BASE32[(value >>> (bits - 5)) & 31]
      bits -= 5
    }
  }
  if (bits > 0) out += BASE32[(value << (5 - bits)) & 31]
  return out
}

export function base32Decode(input: string): Buffer {
  const clean = input.replace(/=+$/, '').replace(/\s+/g, '').toUpperCase()
  let bits = 0
  let value = 0
  const out: number[] = []
  for (const char of clean) {
    const index = BASE32.indexOf(char)
    if (index < 0) throw new Error('Clave no válida.')
    value = (value << 5) | index
    bits += 5
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 255)
      bits -= 8
    }
  }
  return Buffer.from(out)
}

export function newTotpSecret(): string {
  return base32Encode(randomBytes(20))
}

/** Código de 6 cifras para un momento dado (contador de 30 s). */
export function totpCode(secret: string, counter: number): string {
  const message = Buffer.alloc(8)
  message.writeBigUInt64BE(BigInt(counter))
  const hmac = createHmac('sha1', base32Decode(secret)).update(message).digest()
  const offset = hmac[hmac.length - 1] & 0x0f
  const binary = ((hmac[offset] & 0x7f) << 24)
    | (hmac[offset + 1] << 16)
    | (hmac[offset + 2] << 8)
    | hmac[offset + 3]
  return String(binary % 10 ** DIGITS).padStart(DIGITS, '0')
}

/**
 * Comprueba el código aceptando 30 s antes o después (relojes desajustados).
 * Devuelve el contador usado, para no aceptar dos veces el mismo código.
 */
export function verifyTotp(secret: string, code: string, nowMs = Date.now()): number | null {
  const clean = code.replace(/\D/g, '')
  if (clean.length !== DIGITS) return null
  const current = Math.floor(nowMs / 1000 / STEP_SECONDS)
  for (const counter of [current, current - 1, current + 1]) {
    const expected = Buffer.from(totpCode(secret, counter))
    if (timingSafeEqual(expected, Buffer.from(clean))) return counter
  }
  return null
}

/** Enlace que lee la app del móvil al escanear el QR. */
export function totpUri(secret: string, accountLabel: string): string {
  const issuer = 'Lunelia Admin'
  return `otpauth://totp/${encodeURIComponent(`${issuer}:${accountLabel}`)}?secret=${secret}&issuer=${encodeURIComponent(issuer)}&algorithm=SHA1&digits=${DIGITS}&period=${STEP_SECONDS}`
}

/** La sesión de este token pasó el segundo paso (la marca es de este inicio de sesión, no de otro). */
export function hasAdminSecondFactor(decoded: Pick<DecodedIdToken, 'auth_time'> & Record<string, unknown>): boolean {
  return typeof decoded.admin2fa === 'number' && decoded.admin2fa === decoded.auth_time
}

export const ADMIN_2FA_REQUIRED = 'admin_2fa_required'
