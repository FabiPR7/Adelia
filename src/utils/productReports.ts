import type { ReservationMinSpendLineItem } from '../types'
import type { VerifiedConsumptionRecord } from '../types/verifiedConsumption'
import {
  buildHourSlotChart,
  formatReportPeriodLabel,
  getReportDateRange,
  type DateRange,
  type HourSlotChartData,
  type ReportPeriodConfig,
} from './reservationReports'

export interface ProductReportKpis {
  verificationCount: number
  totalCents: number
  unitsSold: number
  withProductDetail: number
  withTotalOnly: number
}

export interface ProductSalesAggregate {
  nodeId: string
  name: string
  quantity: number
  totalCents: number
}

export interface ProductTrendChartData {
  labels: string[]
  revenueCents: number[]
}

const MONTH_LABELS = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic']

function mapLineItems(raw: unknown): ReservationMinSpendLineItem[] {
  if (!Array.isArray(raw)) {
    return []
  }

  return raw
    .map((item) => {
      if (!item || typeof item !== 'object') {
        return null
      }

      const line = item as Record<string, unknown>
      const nodeId = typeof line.nodeId === 'string' ? line.nodeId : ''
      const name = typeof line.name === 'string' ? line.name : ''
      const quantity = typeof line.quantity === 'number' ? line.quantity : 0
      const unitPriceCents = typeof line.unitPriceCents === 'number' ? line.unitPriceCents : 0
      const lineTotalCents = typeof line.lineTotalCents === 'number' ? line.lineTotalCents : 0

      if (!nodeId || quantity < 1) {
        return null
      }

      return { nodeId, name, quantity, unitPriceCents, lineTotalCents }
    })
    .filter((item): item is ReservationMinSpendLineItem => item !== null)
}

function toDate(value: unknown): Date | null {
  const fromTimestamp = (value as { toDate?: () => Date } | null)?.toDate?.()
  if (fromTimestamp) return fromTimestamp
  if (typeof value === 'string') {
    const parsed = new Date(value)
    return Number.isNaN(parsed.getTime()) ? null : parsed
  }
  return null
}

/**
 * Un consumo verificado tal y como lo guarda el servidor. Los de «sin importe»
 * (`skip`) no sirven para el informe y se descartan.
 */
export function mapVerifiedConsumptionDoc(
  id: string,
  data: Record<string, unknown>,
): VerifiedConsumptionRecord | null {
  const mode = data.mode === 'products' ? 'products' : data.mode === 'total' ? 'total' : null
  const totalCents = typeof data.totalCents === 'number' ? data.totalCents : null
  if (!mode || totalCents == null) {
    return null
  }

  const verifiedAt = toDate(data.verifiedAt)
  const reservationStartTime = toDate(data.reservationStartTime)
  if (!verifiedAt || !reservationStartTime) {
    return null
  }

  const reservationId = typeof data.reservationId === 'string' ? data.reservationId : id
  return {
    id,
    companyId: typeof data.companyId === 'string' ? data.companyId : '',
    reservationId,
    clientName: typeof data.clientName === 'string' ? data.clientName : '',
    clientEmail: typeof data.clientEmail === 'string' ? data.clientEmail : '',
    pax: typeof data.pax === 'number' ? data.pax : 0,
    reservationStartTime,
    promotionId: typeof data.promotionId === 'string' ? data.promotionId : null,
    minimumSpendCents: typeof data.minimumSpendCents === 'number' ? data.minimumSpendCents : 0,
    mode,
    totalCents,
    lineItems: mapLineItems(data.lineItems),
    verifiedAt,
    meetsMinimumSpend: data.meetsMinimumSpend === true,
    // Los consumos sin reserva (el cliente enseña el código en el local) no tienen reserva.
    source: data.source === 'walk_in' || (data.source !== 'reservation' && reservationId.startsWith('consume-'))
      ? 'walk_in'
      : 'reservation',
  }
}

export function filterVerifiedInRange(
  records: VerifiedConsumptionRecord[],
  range: DateRange,
): VerifiedConsumptionRecord[] {
  return records.filter(
    (record) =>
      record.reservationStartTime >= range.start
      && record.reservationStartTime <= range.end,
  )
}

function unitsOf(record: VerifiedConsumptionRecord): number {
  return record.lineItems.reduce((sum, item) => sum + item.quantity, 0)
}

/**
 * Suma por producto. El nombre que sale es el de la verificación más reciente: si el
 * local lo renombró en la carta, el informe enseña el nombre de ahora.
 */
export function computeTopProducts(
  records: VerifiedConsumptionRecord[],
  limit = Number.POSITIVE_INFINITY,
): ProductSalesAggregate[] {
  const productMap = new Map<string, ProductSalesAggregate & { seenAt: number }>()

  for (const record of records) {
    const seenAt = record.verifiedAt.getTime()
    for (const item of record.lineItems) {
      const existing = productMap.get(item.nodeId)
      if (existing) {
        existing.quantity += item.quantity
        existing.totalCents += item.lineTotalCents
        if (seenAt > existing.seenAt && item.name) {
          existing.name = item.name
          existing.seenAt = seenAt
        }
        continue
      }

      productMap.set(item.nodeId, {
        nodeId: item.nodeId,
        name: item.name || 'Producto',
        quantity: item.quantity,
        totalCents: item.lineTotalCents,
        seenAt,
      })
    }
  }

  return [...productMap.values()]
    .map(({ seenAt: _seenAt, ...product }) => product)
    .sort((left, right) => right.quantity - left.quantity || right.totalCents - left.totalCents || left.name.localeCompare(right.name, 'es'))
    .slice(0, limit)
}

export function computeProductKpis(records: VerifiedConsumptionRecord[]): ProductReportKpis {
  let unitsSold = 0
  let withProductDetail = 0
  let withTotalOnly = 0
  let totalCents = 0

  for (const record of records) {
    totalCents += record.totalCents
    if (record.mode === 'products' && record.lineItems.length > 0) {
      withProductDetail += 1
      unitsSold += unitsOf(record)
    } else {
      withTotalOnly += 1
    }
  }

  return {
    verificationCount: records.length,
    totalCents,
    unitsSold,
    withProductDetail,
    withTotalOnly,
  }
}

/** Ingresos verificados por día (mes), por mes (trimestre y año). */
export function computeProductTrendChartData(
  records: VerifiedConsumptionRecord[],
  config: ReportPeriodConfig,
): ProductTrendChartData {
  const filtered = filterVerifiedInRange(records, getReportDateRange(config))

  if (config.granularity === 'monthly') {
    const daysInMonth = new Date(config.year, config.month, 0).getDate()
    const revenueCents = Array.from({ length: daysInMonth }, () => 0)
    for (const record of filtered) {
      revenueCents[record.reservationStartTime.getDate() - 1] += record.totalCents
    }
    return { labels: revenueCents.map((_, index) => String(index + 1)), revenueCents }
  }

  const firstMonth = config.granularity === 'quarterly' ? (config.quarter - 1) * 3 : 0
  const months = config.granularity === 'quarterly' ? 3 : 12
  const revenueCents = Array.from({ length: months }, () => 0)
  for (const record of filtered) {
    const index = record.reservationStartTime.getMonth() - firstMonth
    if (index >= 0 && index < months) {
      revenueCents[index] += record.totalCents
    }
  }
  return { labels: MONTH_LABELS.slice(firstMonth, firstMonth + months), revenueCents }
}

/**
 * Ingresos verificados por franja horaria. Antes contaba unidades por hora exacta
 * («16:43», «22:30»…): las verificaciones de «solo importe» salían a cero y cada
 * minuto era una barra distinta.
 */
export function computeProductHourChartData(records: VerifiedConsumptionRecord[]): HourSlotChartData {
  return buildHourSlotChart(records.map((record) => ({
    hour: record.reservationStartTime.getHours(),
    amount: record.totalCents,
  })))
}

export function computeModeDistribution(records: VerifiedConsumptionRecord[]): {
  withProducts: number
  totalOnly: number
} {
  const kpis = computeProductKpis(records)
  return { withProducts: kpis.withProductDetail, totalOnly: kpis.withTotalOnly }
}

export { formatReportPeriodLabel, getReportDateRange }
