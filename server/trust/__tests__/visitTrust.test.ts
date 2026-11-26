import { describe, expect, it } from 'vitest'
import {
  TRUST_RULES,
  filterTrustedReservations,
  filterTrustedReviews,
  normalizePhone,
  type CustomerTrust,
  type OwnerInfo,
} from '../visitTrust.ts'
import { activeFraudBan, computeFraudSignals } from '../fraudSignals.ts'

const NOW = Date.parse('2026-11-26T12:00:00Z')
const C = 'local1'
const owner: OwnerInfo = { ownerUid: 'dueno', emails: new Set(['dueno@bar.com']), phones: new Set([normalizePhone('+34 600 111 222')]) }
const owners = new Map([[C, owner]])

let seq = 0
const res = (over: Record<string, unknown> = {}) => ({
  __id: `r${seq += 1}`,
  companyId: C,
  status: 'confirmed',
  startTime: new Date(Date.parse('2026-11-10T20:00:00Z') + seq * 3_600_000),
  pax: 2,
  ...over,
})
const trusted = (...uids: string[]) => new Map<string, CustomerTrust>(uids.map((uid) => [uid, { trusted: true }]))
const run = (list: Array<Record<string, unknown>>, trust = new Map<string, CustomerTrust>()) =>
  filterTrustedReservations(list, { owners, trust, now: NOW })

describe('filtro de confianza: lado del restaurante', () => {
  it('cuentan los clientes de verdad que vinieron', () => {
    const { kept, reports } = run([res({ customerUid: 'ana' }), res({ customerUid: 'luis' })], trusted('ana', 'luis'))
    expect(kept).toHaveLength(2)
    expect(reports.get(C)?.byKind.customer).toBe(2)
  })

  it('nunca cuenta el dueño: su cuenta, su correo o su teléfono (en cualquier formato)', () => {
    const { kept, reports } = run([
      res({ customerUid: 'dueno' }),
      res({ clientEmail: ' Dueno@Bar.com ', source: 'panel' }),
      res({ clientPhone: '600111222', source: 'guest' }),
    ], trusted('dueno'))
    expect(kept).toHaveLength(0)
    expect(reports.get(C)?.excluded.owner).toBe(3)
  })

  it('las cuentas nuevas o sin verificar esperan (no cuentan aún)', () => {
    const trust = new Map<string, CustomerTrust>([['nueva', { trusted: false, reason: 'new' }]])
    const { kept, reports } = run([res({ customerUid: 'nueva' })], trust)
    expect(kept).toHaveLength(0)
    expect(reports.get(C)?.excluded.untrusted).toBe(1)
  })

  it('reservas futuras, pendientes o canceladas no cuentan; los «no vino» se guardan como faltas', () => {
    const { kept, reports } = run([
      res({ customerUid: 'ana', startTime: new Date(NOW + 86_400_000) }),
      res({ customerUid: 'ana', status: 'completed' }),
      res({ customerUid: 'ana', status: 'cancelled', noShow: true }),
    ], trusted('ana'))
    expect(kept).toHaveLength(1)
    expect(kept[0].noShow).toBe(true)
    expect(reports.get(C)?.excluded.future).toBe(1)
  })

  it('topes por persona: 1 al día y 4 al mes', () => {
    const sameDay = [res({ customerUid: 'ana', startTime: new Date('2026-11-12T13:00:00Z') }), res({ customerUid: 'ana', startTime: new Date('2026-11-12T20:00:00Z') })]
    expect(run(sameDay, trusted('ana')).kept).toHaveLength(1)
    const tenDays = Array.from({ length: 10 }, (_, i) => res({ customerUid: 'ana', startTime: new Date(Date.parse('2026-11-01T20:00:00Z') + i * 86_400_000) }))
    const { kept, reports } = run(tenDays, trusted('ana'))
    expect(kept).toHaveLength(TRUST_RULES.maxPerMonth)
    expect(reports.get(C)?.excluded.perMonth).toBe(6)
  })

  it('reservas por teléfono (panel) cuentan, pero con tope frente a las de clientes', () => {
    const customers = Array.from({ length: 20 }, (_, i) => res({ customerUid: `c${i}` }))
    const panel = Array.from({ length: 30 }, (_, i) => res({ source: 'panel', clientPhone: `6000000${String(i).padStart(2, '0')}` }))
    const { reports } = run([...customers, ...panel], trusted(...customers.map((item) => String(item.customerUid))))
    // Tope del panel: la mitad del resto (20 clientes) = 10.
    expect(reports.get(C)?.byKind.panel).toBe(10)
    expect(reports.get(C)?.excluded.panelCap).toBe(20)
  })

  it('un local que solo trabaja por teléfono no se queda a cero (mínimo garantizado)', () => {
    const panel = Array.from({ length: 8 }, (_, i) => res({ source: 'panel', clientPhone: `61100000${i}` }))
    expect(run(panel).reports.get(C)?.byKind.panel).toBe(TRUST_RULES.panelFloor)
  })

  it('invitados sin cuenta: cuentan con tope (mínimo 10 o el doble de los clientes)', () => {
    const guests = Array.from({ length: 25 }, (_, i) => res({ source: 'guest', clientEmail: `g${i}@x.com` }))
    const { reports } = run(guests)
    expect(reports.get(C)?.byKind.guest).toBe(TRUST_RULES.guestFloor)
    expect(reports.get(C)?.excluded.guestCap).toBe(15)
  })
})

describe('reseñas que cuentan para premios', () => {
  it('solo de quien vino (o validó consumo con PIN) y nunca del dueño', () => {
    const kept = [res({ customerUid: 'ana' })]
    const reviews = [
      { __id: 'ana', rating: 5 },
      { __id: 'desconocido', rating: 5 },
      { __id: 'dueno', rating: 5, reservationId: 'consumo:x' },
      { __id: 'pepe', rating: 4, reservationId: 'consumo:abc' },
    ]
    expect(filterTrustedReviews(reviews, kept, owner).map((review) => review.__id)).toEqual(['ana', 'pepe'])
  })
})

describe('señales de trampa y pausa', () => {
  it('avisa del dueño, cuentas nuevas, repetidos y subidones', () => {
    const report = { counted: 30, excluded: { owner: 2, untrusted: 6, perDay: 3, perMonth: 4, panelCap: 5 }, byKind: { customer: 30, guest: 0, panel: 0 } }
    const thisMonth = Array.from({ length: 30 }, (_, i) => ({ status: 'confirmed', startTime: new Date(Date.parse('2026-11-02T20:00:00Z') + i * 3_600_000) }))
    const { signals, score } = computeFraudSignals(report, thisMonth, NOW)
    expect(signals.map((signal) => signal.kind)).toEqual(['owner', 'untrusted', 'repeat', 'overCap', 'spike'])
    expect(score).toBeGreaterThan(0)
  })

  it('sin nada raro, sin señales', () => {
    const { signals } = computeFraudSignals({ counted: 5, excluded: {}, byKind: { customer: 5, guest: 0, panel: 0 } }, [], NOW)
    expect(signals).toEqual([])
  })

  it('la pausa vale hasta su fecha', () => {
    expect(activeFraudBan({ fraudBan: { until: NOW + 1000, reason: 'x', at: NOW } }, NOW)).not.toBeNull()
    expect(activeFraudBan({ fraudBan: { until: NOW - 1000, reason: 'x', at: NOW } }, NOW)).toBeNull()
    expect(activeFraudBan({}, NOW)).toBeNull()
  })
})
