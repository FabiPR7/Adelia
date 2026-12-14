import type { Reservation, ReservationDepositStatus } from '../types'

/** Cómo acabó la fianza de una reserva, dicho como lo entiende el local. */
export type DepositOutcome = 'captured' | 'held' | 'released' | 'failed'

export interface DepositTotals {
  count: number
  cents: number
}

export interface DepositRow {
  reservation: Reservation
  outcome: DepositOutcome
  cents: number
  /** Por qué se cobró o qué pasó («No vino», «Canceló tarde», «Devuelta»…). */
  reason: string
}

export interface DepositReport {
  captured: DepositTotals
  held: DepositTotals
  released: DepositTotals
  failed: DepositTotals
  rows: DepositRow[]
}

export const DEPOSIT_OUTCOME_LABEL: Record<DepositOutcome, string> = {
  captured: 'Cobrada',
  held: 'Retenida',
  released: 'Devuelta',
  failed: 'No se pudo cobrar',
}

function outcomeOf(status: ReservationDepositStatus | null | undefined): DepositOutcome | null {
  switch (status) {
    case 'captured': return 'captured'
    case 'authorized': return 'held'
    case 'released': return 'released'
    case 'failed': return 'failed'
    default: return null
  }
}

function reasonOf(reservation: Reservation, outcome: DepositOutcome): string {
  if (outcome === 'captured') {
    if (reservation.noShow) return 'No vino'
    if (reservation.status === 'cancelled' && reservation.cancelledBy === 'client') return 'Canceló tarde'
    return 'Cobrada'
  }
  if (outcome === 'held') return 'Hasta que pase la reserva'
  if (outcome === 'released') {
    if (reservation.status === 'cancelled') {
      return reservation.cancelledBy === 'restaurant' ? 'La cancelaste tú' : 'Canceló a tiempo'
    }
    return 'Vino a la reserva'
  }
  return 'Revísala en Stripe'
}

/** Fianzas del periodo: cuántas se cobraron, siguen retenidas, se devolvieron o fallaron. */
export function summarizeDeposits(reservations: Reservation[]): DepositReport {
  const empty = (): DepositTotals => ({ count: 0, cents: 0 })
  const report: DepositReport = { captured: empty(), held: empty(), released: empty(), failed: empty(), rows: [] }
  for (const reservation of reservations) {
    const outcome = outcomeOf(reservation.depositStatus)
    const cents = Math.max(0, Math.round(reservation.depositAmountCents ?? 0))
    if (!outcome || cents <= 0) continue
    report[outcome].count += 1
    report[outcome].cents += cents
    report.rows.push({ reservation, outcome, cents, reason: reasonOf(reservation, outcome) })
  }
  report.rows.sort((left, right) => right.reservation.startTime.getTime() - left.reservation.startTime.getTime())
  return report
}

export function formatEuros(cents: number): string {
  return new Intl.NumberFormat('es-ES', {
    style: 'currency',
    currency: 'EUR',
    minimumFractionDigits: cents % 100 === 0 ? 0 : 2,
  }).format(cents / 100)
}
