import { onDocumentWritten } from 'firebase-functions/v2/firestore'
import {
  claimEntry,
  refreshMonthSummary,
  reservationEntry,
  reviewEntry,
  toMillis,
  writeLedgerEntry,
} from '../server/stats/companyLedger.ts'

/**
 * Mantienen el libro de cuentas de cada local (server/stats/companyLedger.ts):
 * cada cambio de una reserva, reseña o premio canjeado se copia en su quincena
 * (sin leer nada) y se recalcula el resumen de ese mes para la liga (2 lecturas).
 * Así la liga, las insignias y los marcos no leen todo el historial.
 */
const base = { database: 'adelia', region: 'europe-southwest1' } as const

async function refreshMonths(companyId: string, months: string[]): Promise<void> {
  for (const month of months) {
    await refreshMonthSummary(companyId, month).catch((error) => {
      console.error(`Ledger month summary failed for ${companyId} ${month}:`, error)
    })
  }
}

export const onReservationWrittenLedger = onDocumentWritten(
  { ...base, document: 'reservations/{reservationId}' },
  async (event) => {
    const before = event.data?.before.data() ?? null
    const after = event.data?.after.data() ?? null
    const companyId = String(after?.companyId ?? before?.companyId ?? '')
    if (!companyId) return
    try {
      // Si cambió de local (no debería), se quita del anterior.
      const beforeCompany = String(before?.companyId ?? '')
      if (before && beforeCompany && beforeCompany !== companyId) {
        const months = await writeLedgerEntry(beforeCompany, 'res', event.params.reservationId, { t: toMillis(before.startTime) }, null)
        await refreshMonths(beforeCompany, months)
      }
      const months = await writeLedgerEntry(
        companyId,
        'res',
        event.params.reservationId,
        before && beforeCompany === companyId && toMillis(before.startTime) ? { t: toMillis(before.startTime) } : null,
        after ? reservationEntry(after) : null,
      )
      await refreshMonths(companyId, months)
    } catch (error) {
      console.error(`Ledger reservation failed for ${event.params.reservationId}:`, error)
    }
  },
)

export const onReviewWrittenLedger = onDocumentWritten(
  { ...base, document: 'companies/{companyId}/reviews/{reviewId}' },
  async (event) => {
    const before = event.data?.before.data() ?? null
    const after = event.data?.after.data() ?? null
    const { companyId, reviewId } = event.params
    try {
      const months = await writeLedgerEntry(
        companyId,
        'rev',
        reviewId,
        before && toMillis(before.createdAt) ? { t: toMillis(before.createdAt) } : null,
        after ? reviewEntry(reviewId, after) : null,
      )
      await refreshMonths(companyId, months)
    } catch (error) {
      console.error(`Ledger review failed for ${companyId}/${reviewId}:`, error)
    }
  },
)

export const onPromotionClaimWrittenLedger = onDocumentWritten(
  { ...base, document: 'promotionClaims/{claimId}' },
  async (event) => {
    const before = event.data?.before.data() ?? null
    const after = event.data?.after.data() ?? null
    const companyId = String(after?.companyId ?? before?.companyId ?? '')
    if (!companyId) return
    try {
      const months = await writeLedgerEntry(
        companyId,
        'clm',
        event.params.claimId,
        before && toMillis(before.claimedAt) ? { t: toMillis(before.claimedAt) } : null,
        after ? claimEntry(after) : null,
      )
      await refreshMonths(companyId, months)
    } catch (error) {
      console.error(`Ledger claim failed for ${event.params.claimId}:`, error)
    }
  },
)
