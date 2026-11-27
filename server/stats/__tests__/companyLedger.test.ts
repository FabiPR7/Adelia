import { describe, expect, it, vi } from 'vitest'

// Las funciones puras del libro no tocan la base de datos.
vi.mock('../../firebase-admin.ts', () => ({ adminDb: { collection: () => ({ doc: () => ({}) }) }, adminAuth: {} }))

const { expandReservations, expandReviews, ledgerHalf, reservationEntry, reviewEntry, claimEntry } = await import('../companyLedger.ts')
const { Timestamp } = await import('firebase-admin/firestore')

describe('libro de cuentas', () => {
  it('reparte por quincenas en hora de Madrid', () => {
    expect(ledgerHalf(Date.parse('2026-11-15T22:30:00Z'))).toBe('2026-11-a') // 23:30 del 15 en Madrid
    expect(ledgerHalf(Date.parse('2026-11-15T23:30:00Z'))).toBe('2026-11-b') // 00:30 del 16
    expect(ledgerHalf(Date.parse('2026-11-30T23:30:00Z'))).toBe('2026-12-a') // 00:30 del 1 de diciembre
  })

  it('guarda la reserva compacta y la vuelve a dar como documento', () => {
    const start = Timestamp.fromMillis(Date.parse('2026-11-20T20:00:00Z'))
    const entry = reservationEntry({
      startTime: start, status: 'confirmed', pax: 6, customerUid: 'u1',
      clientEmail: ' Ana@Mail.com ', clientPhone: '+34 600 111 222', source: 'panel', clientName: 'Ana',
    })
    expect(entry).toMatchObject({ s: 'confirmed', ns: 0, p: 6, u: 'u1', e: 'ana@mail.com', ph: '600111222', src: 'panel' })
    const [doc] = expandReservations('c1', [{ half: '2026-11-b', res: { r1: entry! }, rev: {}, clm: {} }])
    expect(doc).toMatchObject({ __id: 'r1', companyId: 'c1', status: 'confirmed', noShow: false, pax: 6, customerUid: 'u1', source: 'panel' })
    expect(doc.startTime.toMillis()).toBe(start.toMillis())
  })

  it('una reserva sin fecha no entra', () => {
    expect(reservationEntry({ status: 'confirmed' })).toBeNull()
    expect(claimEntry({ customerUid: 'u1' })).toBeNull()
  })

  it('reseñas: autor, nota y respuesta', () => {
    const created = Timestamp.fromMillis(Date.parse('2026-11-02T10:00:00Z'))
    const replied = Timestamp.fromMillis(Date.parse('2026-11-03T10:00:00Z'))
    const entry = reviewEntry('uid9', { createdAt: created, rating: 5, ownerReply: { text: 'Gracias', createdAt: replied }, reservationId: 'consumo:1' })
    expect(entry).toMatchObject({ r: 5, u: 'uid9', rx: 1, rt: replied.toMillis(), rid: 'consumo:1' })
    const [doc] = expandReviews([{ half: '2026-11-a', res: {}, rev: { uid9: entry! }, clm: {} }])
    expect(doc.customerUid).toBe('uid9')
    expect(doc.ownerReply.createdAt.toMillis()).toBe(replied.toMillis())
    const noReply = reviewEntry('uid8', { createdAt: created, rating: 3, ownerReply: { text: '  ' } })
    expect(noReply?.rx).toBe(0)
    expect(expandReviews([{ half: 'x', res: {}, rev: { uid8: noReply! }, clm: {} }])[0].ownerReply).toBeUndefined()
  })
})
