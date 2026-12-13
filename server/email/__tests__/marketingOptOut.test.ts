import { describe, expect, it, vi } from 'vitest'

vi.mock('../../firebase-admin.ts', () => ({ adminDb: {} }))

const {
  buildMarketingHeaders,
  buildReservationEmailHtml,
  buildReservationEmailText,
  buildSampleReservationEmailData,
} = await import('../buildReservationEmail.ts')
const { DEFAULT_RECEIVED_TEMPLATE, normalizeReservationEmailTemplate } = await import('../emailTemplateDefaults.ts')
const {
  buildMarketingOptOutUrl,
  marketingOptOutKey,
  marketingOptOutToken,
  verifyMarketingOptOutToken,
} = await import('../marketingOptOut.ts')

function promoEmail(extra: Record<string, unknown> = {}) {
  const template = normalizeReservationEmailTemplate(
    { ...DEFAULT_RECEIVED_TEMPLATE, showPromotion: true, promotionTitle: 'Postre gratis', promotionMessage: 'Solo hoy' },
    DEFAULT_RECEIVED_TEMPLATE,
  )
  return { ...buildSampleReservationEmailData('received', { name: 'Casa Pepe', slug: 'casa-pepe' }, template), ...extra }
}

describe('baja de la publicidad en los correos de reserva', () => {
  it('cada correo con ofertas lleva su enlace de baja y las cabeceras de baja en un clic', () => {
    const url = buildMarketingOptOutUrl('res1', 'cancel-token')
    const data = promoEmail({ marketingOptOutUrl: url })
    const html = buildReservationEmailHtml(data, { logoMode: 'remote' })
    expect(html).toContain('Postre gratis')
    expect(html).toContain('Darte de baja')
    expect(html).toContain('/api/public/email-preferences/optout?r=res1')
    expect(buildReservationEmailText(data)).toContain(url)
    expect(buildMarketingHeaders(data)).toEqual({
      'List-Unsubscribe': `<${url}>`,
      'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
    })
  })

  it('quien se dio de baja recibe el correo sin ofertas ni cabeceras', () => {
    const data = promoEmail({ promotionsBlocked: true, marketingOptOutUrl: buildMarketingOptOutUrl('res1', 'x') })
    expect(buildReservationEmailHtml(data, { logoMode: 'remote' })).not.toContain('Postre gratis')
    expect(buildReservationEmailText(data)).not.toContain('Postre gratis')
    expect(buildMarketingHeaders(data)).toBeUndefined()
  })

  it('el enlace no sirve para otra reserva ni revela la clave de cancelar', () => {
    const token = marketingOptOutToken('res1', 'cancel-token')
    expect(token).not.toContain('cancel-token')
    expect(verifyMarketingOptOutToken('res1', 'cancel-token', token)).toBe(true)
    expect(verifyMarketingOptOutToken('res2', 'cancel-token', token)).toBe(false)
    expect(verifyMarketingOptOutToken('res1', 'otra', token)).toBe(false)
    expect(verifyMarketingOptOutToken('res1', 'cancel-token', 'x')).toBe(false)
  })

  it('la baja se guarda por un resumen del correo, igual con mayúsculas o espacios', () => {
    expect(marketingOptOutKey(' Ana@Mail.com ')).toBe(marketingOptOutKey('ana@mail.com'))
    expect(marketingOptOutKey('ana@mail.com')).not.toContain('ana')
  })
})
