import { describe, expect, it } from 'vitest'
import { countLadderVisits } from '../ladderProgress.ts'

const NOW = Date.parse('2026-11-26T12:00:00Z')
const visit = (iso: string, over: Record<string, unknown> = {}) => ({
  companyId: 'cafe',
  status: 'confirmed',
  startTime: { toDate: () => new Date(iso) },
  ...over,
})

describe('promos de «cada N visitas»', () => {
  it('un cliente fiel que viene a diario completa la promo (sin tope al mes)', () => {
    const daily = Array.from({ length: 12 }, (_, i) => visit(new Date(Date.parse('2026-11-01T09:00:00Z') + i * 86_400_000).toISOString()))
    expect(countLadderVisits(daily, 'cafe', { now: NOW })).toBe(12)
  })

  it('dos reservas el mismo día cuentan una', () => {
    expect(countLadderVisits([visit('2026-11-20T09:00:00Z'), visit('2026-11-20T20:00:00Z')], 'cafe', { now: NOW })).toBe(1)
  })

  it('no cuentan reservas futuras, sin asistir, de otro local ni sin el gasto mínimo validado', () => {
    const list = [
      visit('2026-12-01T09:00:00Z'),
      visit('2026-11-10T09:00:00Z', { status: 'completed' }),
      visit('2026-11-11T09:00:00Z', { companyId: 'otro' }),
      visit('2026-11-12T09:00:00Z', { minimumSpendCents: 1500, promotionVisitStatus: 'pending' }),
      visit('2026-11-13T09:00:00Z', { minimumSpendCents: 1500, promotionVisitStatus: 'eligible' }),
    ]
    expect(countLadderVisits(list, 'cafe', { now: NOW })).toBe(1)
  })

  it('el dueño no puede ganarse las promos de su propio local', () => {
    expect(countLadderVisits([visit('2026-11-20T09:00:00Z')], 'cafe', { now: NOW, ownerUid: 'dueno', customerUid: 'dueno' })).toBe(0)
  })
})
