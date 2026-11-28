import { describe, expect, it } from 'vitest'
import type { Reservation } from '../../types'
import { reportClientKey } from '../clientReportKey'
import {
  buildFirstVisitMap,
  computeClientKpis,
  computeClientsDirectory,
  computeRecencyData,
  computeRetentionData,
  isVisit,
  type ClientHistory,
} from '../clientReports'

const NOW = new Date(2026, 10, 28, 12).getTime()
let seq = 0

function reservation(changes: Partial<Reservation>): Reservation {
  seq += 1
  return {
    id: `r${seq}`,
    companyId: 'c1',
    tableId: 't1',
    clientName: 'Ana',
    clientEmail: 'ana@example.com',
    clientPhone: '',
    pax: 2,
    notes: '',
    startTime: new Date(2026, 10, 10, 21),
    endTime: new Date(2026, 10, 10, 22),
    status: 'confirmed',
    cancelToken: '',
    createdAt: new Date(2026, 10, 1),
    ...changes,
  } as Reservation
}

const NOVEMBER = { granularity: 'monthly' as const, year: 2026, month: 11, quarter: 4 }
const JANUARY = { granularity: 'monthly' as const, year: 2026, month: 1, quarter: 1 }

describe('clave de cliente', () => {
  it('el mismo teléfono con o sin prefijo es el mismo cliente', () => {
    expect(reportClientKey('', '+34 600 111 222', 'Ana', 'a')).toBe(reportClientKey('', '600111222', 'ana', 'b'))
  })

  it('cada cuenta borrada va por su lado (antes se juntaban todas)', () => {
    expect(reportClientKey('', '', 'Cliente eliminado', 'a')).not.toBe(reportClientKey('', '', 'Cliente eliminado', 'b'))
  })
})

describe('visitas', () => {
  it('ni las canceladas ni las que aún no han llegado cuentan como visita', () => {
    expect(isVisit(reservation({ status: 'cancelled' }), NOW)).toBe(false)
    expect(isVisit(reservation({ startTime: new Date(2026, 11, 5) }), NOW)).toBe(false)
    expect(isVisit(reservation({ status: 'completed' }), NOW)).toBe(true)
  })

  it('un cliente que solo canceló no sale como cliente del mes', () => {
    const rows = [reservation({ status: 'cancelled', clientEmail: 'solo@cancela.com' })].filter((row) => isVisit(row, NOW))
    expect(computeClientKpis(rows, buildFirstVisitMap(rows), NOVEMBER).total).toBe(0)
  })
})

describe('clientes de años anteriores', () => {
  const history: ClientHistory = new Map([['ana@example.com', { first: new Date(2024, 3, 1).getTime(), last: new Date(2025, 11, 20).getTime() }]])

  it('en enero, un cliente de siempre es recurrente y no nuevo', () => {
    const visits = [reservation({ startTime: new Date(2026, 0, 10, 21) })]
    const kpis = computeClientKpis(visits, buildFirstVisitMap(visits, history), JANUARY)
    expect(kpis).toEqual({ total: 1, newClients: 0, recurring: 1 })
  })

  it('la ficha del año enseña su primera visita de siempre', () => {
    const visits = [reservation({ startTime: new Date(2026, 0, 10, 21) })]
    const [row] = computeClientsDirectory(visits, buildFirstVisitMap(visits, history))
    expect(row.firstVisit.getFullYear()).toBe(2024)
  })

  it('la retención de enero mira a los nuevos de diciembre del año anterior', () => {
    const decHistory: ClientHistory = new Map([['ana@example.com', { first: new Date(2025, 11, 5).getTime(), last: new Date(2025, 11, 5).getTime() }]])
    const visits = [reservation({ startTime: new Date(2026, 0, 10, 21) })]
    const data = computeRetentionData(visits, buildFirstVisitMap(visits, decHistory), JANUARY, NOW)
    expect(data).toEqual({ labels: ['Dic → Ene'], acquired: [1], returnedNextMonth: [1] })
  })

  it('«última visita» cuenta a quien no ha vuelto este año, desde hoy y no desde fin de mes', () => {
    const visits: Reservation[] = []
    const data = computeRecencyData(visits, history, buildFirstVisitMap(visits, history), new Date(NOW))
    expect(data.values[3]).toBe(1)
  })
})
