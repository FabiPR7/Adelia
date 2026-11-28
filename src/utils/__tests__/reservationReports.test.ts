import { describe, expect, it } from 'vitest'
import type { Reservation } from '../../types'
import { previousPeriodConfig } from '../../components/reports/ReportKit'
import { neutralizeFormula } from '../exportSpreadsheet'
import {
  computeHourSlotChartData,
  computeStatusDistribution,
  computeTrendChartData,
  reportStatusKind,
} from '../reservationReports'

const NOW = new Date(2026, 10, 20, 12, 0).getTime()

function reservation(changes: Partial<Reservation>): Reservation {
  return {
    id: Math.random().toString(36).slice(2),
    companyId: 'c1',
    tableId: 't1',
    clientName: 'Ana',
    clientEmail: '',
    clientPhone: '',
    pax: 2,
    notes: '',
    startTime: new Date(2026, 10, 10, 21, 0),
    endTime: new Date(2026, 10, 10, 22, 30),
    status: 'completed',
    cancelToken: '',
    createdAt: new Date(2026, 10, 1),
    ...changes,
  } as Reservation
}

describe('estado de cada reserva en el informe', () => {
  it('separa las pasadas sin marcar de las próximas, y «no vino» de canceladas', () => {
    expect(reportStatusKind(reservation({}), NOW)).toBe('pending')
    expect(reportStatusKind(reservation({ startTime: new Date(2026, 10, 25, 21) }), NOW)).toBe('upcoming')
    expect(reportStatusKind(reservation({ status: 'confirmed' }), NOW)).toBe('attended')
    expect(reportStatusKind(reservation({ status: 'cancelled' }), NOW)).toBe('cancelled')
    expect(reportStatusKind(reservation({ status: 'cancelled', noShow: true }), NOW)).toBe('noShow')
  })

  it('el gráfico de estados cuenta cada tipo', () => {
    const data = computeStatusDistribution([
      reservation({}),
      reservation({ startTime: new Date(2026, 10, 25, 21) }),
      reservation({ status: 'cancelled', noShow: true }),
    ], NOW)
    expect(data).toEqual({ attended: 0, pending: 1, upcoming: 1, cancelled: 0, noShow: 1 })
  })

  it('la evolución del mes pone cada reserva en su día y su estado', () => {
    const data = computeTrendChartData(
      [reservation({}), reservation({ status: 'cancelled', noShow: true })],
      { granularity: 'monthly', year: 2026, month: 11, quarter: 4 },
      NOW,
    )
    expect(data.labels).toHaveLength(30)
    expect(data.pending[9]).toBe(1)
    expect(data.cancelled[9]).toBe(1)
    expect(data.total[9]).toBe(2)
  })
})

describe('franjas horarias', () => {
  it('no pierde las reservas de la mañana ni las de después de medianoche', () => {
    const data = computeHourSlotChartData([
      reservation({ startTime: new Date(2026, 10, 10, 8, 0) }),
      reservation({ startTime: new Date(2026, 10, 10, 0, 30) }),
      reservation({ startTime: new Date(2026, 10, 10, 13, 0) }),
    ])
    expect(data.labels[0]).toBe('Antes de 12h')
    expect(data.values.reduce((sum, value) => sum + value, 0)).toBe(3)
    expect(data.values[data.labels.indexOf('Desde 22h')]).toBe(1)
  })

  it('la franja de la mañana no sale si no hay reservas en ella', () => {
    const data = computeHourSlotChartData([reservation({})])
    expect(data.labels).not.toContain('Antes de 12h')
  })
})

describe('periodo anterior para comparar', () => {
  it('enero se compara con diciembre, el 1.er trimestre con el 4.º y el año con el anterior', () => {
    expect(previousPeriodConfig({ granularity: 'monthly', year: 2026, month: 1, quarter: 1 }, { acrossYears: true }))
      .toMatchObject({ year: 2025, month: 12 })
    expect(previousPeriodConfig({ granularity: 'quarterly', year: 2026, month: 1, quarter: 1 }, { acrossYears: true }))
      .toMatchObject({ year: 2025, quarter: 4 })
    expect(previousPeriodConfig({ granularity: 'annual', year: 2026, month: 1, quarter: 1 }, { acrossYears: true }))
      .toMatchObject({ year: 2025 })
  })

  it('sin permiso para cambiar de año, sigue sin comparar (informes que cargan un solo año)', () => {
    expect(previousPeriodConfig({ granularity: 'monthly', year: 2026, month: 1, quarter: 1 })).toBeNull()
  })
})

describe('Excel', () => {
  it('neutraliza fórmulas que escribe un cliente', () => {
    expect(neutralizeFormula('=HYPERLINK("x")')).toBe(`'=HYPERLINK("x")`)
    expect(neutralizeFormula('@SUM(A1)')).toBe(`'@SUM(A1)`)
    expect(neutralizeFormula('-1+cmd')).toBe(`'-1+cmd`)
  })

  it('deja los teléfonos y nombres normales como están', () => {
    expect(neutralizeFormula('+34 600 11 22 33')).toBe('+34 600 11 22 33')
    expect(neutralizeFormula('Ana López')).toBe('Ana López')
  })
})
