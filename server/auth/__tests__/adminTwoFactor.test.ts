import { describe, expect, it } from 'vitest'
import { base32Decode, base32Encode, hasAdminSecondFactor, totpCode, verifyTotp } from '../adminTwoFactor.ts'

// Ejemplo oficial del estándar TOTP (RFC 6238): clave «12345678901234567890».
const SECRET = base32Encode(Buffer.from('12345678901234567890'))

describe('código del móvil del admin', () => {
  it('da los mismos códigos que el estándar', () => {
    expect(totpCode(SECRET, Math.floor(59 / 30))).toBe('287082')
    expect(totpCode(SECRET, Math.floor(1111111109 / 30))).toBe('081804')
    expect(totpCode(SECRET, Math.floor(1234567890 / 30))).toBe('005924')
  })

  it('la clave se guarda y se lee igual', () => {
    expect(base32Decode(SECRET).toString()).toBe('12345678901234567890')
  })

  it('acepta el código de ahora y el de hace 30 s, no uno viejo ni uno inventado', () => {
    const now = 1_800_000_000_000
    const counter = Math.floor(now / 30_000)
    expect(verifyTotp(SECRET, totpCode(SECRET, counter), now)).toBe(counter)
    expect(verifyTotp(SECRET, totpCode(SECRET, counter - 1), now)).toBe(counter - 1)
    expect(verifyTotp(SECRET, totpCode(SECRET, counter - 3), now)).toBeNull()
    expect(verifyTotp(SECRET, '12345', now)).toBeNull()
  })

  it('la marca solo vale para la sesión en la que se puso el código', () => {
    expect(hasAdminSecondFactor({ auth_time: 100, admin2fa: 100 })).toBe(true)
    expect(hasAdminSecondFactor({ auth_time: 200, admin2fa: 100 })).toBe(false)
    expect(hasAdminSecondFactor({ auth_time: 100 })).toBe(false)
  })
})
