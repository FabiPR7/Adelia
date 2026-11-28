import { useEffect, useMemo, useRef, useState } from 'react'
import ConfirmDialog from './ConfirmDialog'
import { dateToTimeInput } from '../utils/helpers'
import type { Reservation } from '../types'
import { formatMinimumSpendLabel } from '../utils/promotionOffer'
import {
  reservationHasMinimumSpendRequirement,
  reservationNeedsMinimumSpendReview,
} from '../utils/reservationPromotionEligibility'
import { formatCentsAsEuros } from '../utils/minimumSpendVerification'
import { buildNoShowDepositCopy, reservationHasAuthorizedDeposit } from '../utils/reservationDeposit'
import { reservationStatusView } from '../utils/reservationStatusView'
import styles from './AttendanceCheckModal.module.css'

interface AttendanceCheckModalProps {
  isOpen: boolean
  hour: string
  reservations: Reservation[]
  tableMeta: Record<string, { name: string; capacity: number }>
  isSavingId: string | null
  onDismiss: () => void
  onMarkAttendance: (reservationId: string, status: 'confirmed' | 'cancelled') => Promise<void>
}

/** Qué hay que confirmar antes de marcar «No vino»: la fianza o un cambio de «Asistió». */
type PendingNoShow = { reservation: Reservation; title: string; message: string }

function AttendanceCheckModal({
  isOpen,
  hour,
  reservations,
  tableMeta,
  isSavingId,
  onDismiss,
  onMarkAttendance,
}: AttendanceCheckModalProps) {
  const [pendingNoShow, setPendingNoShow] = useState<PendingNoShow | null>(null)
  const dialogRef = useRef<HTMLDivElement | null>(null)

  const hourReservations = useMemo(
    () =>
      reservations
        .filter((item) => dateToTimeInput(item.startTime) === hour)
        .sort((a, b) => a.clientName.localeCompare(b.clientName, 'es')),
    [hour, reservations],
  )
  const pendingCount = hourReservations.filter((item) => item.status === 'completed').length

  // Al abrir, el foco va a la ventana (con teclado se empieza por ella, no por el fondo).
  useEffect(() => {
    if (isOpen) dialogRef.current?.focus()
  }, [isOpen])

  // Escape cierra la ventana (si no está abierta la confirmación, que tiene la suya).
  useEffect(() => {
    if (!isOpen || pendingNoShow) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onDismiss()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [isOpen, onDismiss, pendingNoShow])

  if (!isOpen && !pendingNoShow) {
    return null
  }

  const handleDismiss = () => {
    setPendingNoShow(null)
    onDismiss()
  }

  // Si cuenta para la promo lo decide el servidor (con gasto mínimo, solo con el PIN).
  const markAttended = (reservation: Reservation) => {
    void onMarkAttendance(reservation.id, 'confirmed')
  }

  const markNoShow = (reservation: Reservation) => {
    if (reservationHasAuthorizedDeposit(reservation)) {
      setPendingNoShow({ reservation, ...buildNoShowDepositCopy(reservation) })
      return
    }
    if (reservation.status === 'confirmed') {
      // Corregir un «Asistió»: al cliente se le quitará lo ganado y contará como falta.
      setPendingNoShow({
        reservation,
        title: 'Cambiar a «No vino»',
        message: `${reservation.clientName || 'Este cliente'} quedará como que no vino: contará como falta y perderá lo que ganó por esta visita. ¿Seguro?`,
      })
      return
    }
    void onMarkAttendance(reservation.id, 'cancelled')
  }

  return (
    <>
    {isOpen ? (
    <div className={styles.overlay} role="presentation">
      <div
        ref={dialogRef}
        className={styles.dialog}
        role="dialog"
        aria-modal="true"
        aria-labelledby="attendance-title"
        tabIndex={-1}
      >
        <header className={styles.header}>
          <div>
            <h2 id="attendance-title">Control de asistencia</h2>
            <p className={styles.subtitle}>
              Reservas de las {hour}
              {pendingCount > 0 ? ` · ${pendingCount} por marcar` : ' · todas marcadas'}
            </p>
          </div>
          <button type="button" className={styles.closeButton} onClick={handleDismiss} aria-label="Cerrar">
            ×
          </button>
        </header>

        {hourReservations.length === 0 ? (
          <p className={styles.empty}>No hay reservas a esta hora.</p>
        ) : (
          <div className={styles.tableWrap}>
            <div className={styles.tableHead} aria-hidden="true">
              <span>Cliente</span>
              <span>Mesa</span>
              <span>Pers.</span>
              <span>¿Asistió?</span>
            </div>
            <ul className={styles.list}>
              {hourReservations.map((reservation) => {
                const table = tableMeta[reservation.tableId]
                const isPending = reservation.status === 'completed'
                const isSaving = isSavingId === reservation.id
                const isNoShow = reservation.status === 'cancelled' && reservation.noShow === true
                const minSpendLabel =
                  reservationHasMinimumSpendRequirement(reservation)
                  && reservation.minimumSpendCents != null
                    ? formatMinimumSpendLabel(reservation.minimumSpendCents)
                    : null
                const verification = reservation.minSpendVerification
                const clientName = reservation.clientName || 'Cliente'

                return (
                  <li key={reservation.id} className={styles.row}>
                    <span className={styles.client}>
                      {clientName}
                      {minSpendLabel && (isPending || reservationNeedsMinimumSpendReview(reservation)) ? (
                        <span className={styles.minSpendHint}>{minSpendLabel}</span>
                      ) : null}
                      {verification ? (
                        <span className={styles.verificationHint}>
                          Verificado: {formatCentsAsEuros(verification.totalCents)}
                          {verification.lineItems.length > 0
                            ? ` · ${verification.lineItems.length} producto${verification.lineItems.length === 1 ? '' : 's'}`
                            : ''}
                        </span>
                      ) : null}
                    </span>
                    <span className={styles.meta}>{table?.name ?? '—'}</span>
                    <span className={styles.meta}>{reservation.pax}</span>
                    <div className={styles.actions}>
                      {isPending ? (
                        <>
                          <button
                            type="button"
                            className={styles.yesButton}
                            disabled={Boolean(isSavingId)}
                            onClick={() => markAttended(reservation)}
                            aria-label={`${clientName}: asistió`}
                          >
                            {isSaving ? '…' : 'Sí'}
                          </button>
                          <button
                            type="button"
                            className={styles.noButton}
                            disabled={Boolean(isSavingId)}
                            onClick={() => markNoShow(reservation)}
                            aria-label={`${clientName}: no vino`}
                          >
                            {isSaving ? '…' : 'No'}
                          </button>
                        </>
                      ) : reservation.status === 'confirmed' || isNoShow ? (
                        <>
                          <span className={reservation.status === 'confirmed' ? styles.resultYes : styles.resultNo}>
                            {reservation.status === 'confirmed' ? 'Asistió' : 'No vino'}
                            {reservation.status === 'confirmed'
                              ? verification
                                ? verification.meetsMinimumSpend
                                  ? ' · Mínimo OK'
                                  : ' · Sin mínimo'
                                : reservationNeedsMinimumSpendReview(reservation)
                                  ? ' · Verificar en app'
                                  : ''
                              : ''}
                          </span>
                          {/* Para corregir un error al pasar lista. */}
                          <button
                            type="button"
                            className={styles.changeButton}
                            disabled={Boolean(isSavingId)}
                            onClick={() => (reservation.status === 'confirmed' ? markNoShow(reservation) : markAttended(reservation))}
                            aria-label={`${clientName}: cambiar a ${reservation.status === 'confirmed' ? '«No vino»' : '«Asistió»'}`}
                          >
                            {isSaving ? '…' : 'Cambiar'}
                          </button>
                        </>
                      ) : (
                        // Cancelada (por el cliente o por el local): no se pasa lista.
                        <span className={styles.resultNo}>{reservationStatusView(reservation).label}</span>
                      )}
                    </div>
                  </li>
                )
              })}
            </ul>
          </div>
        )}

        <footer className={styles.footer}>
          <button type="button" className={styles.laterButton} onClick={handleDismiss}>
            {pendingCount > 0 ? 'Más tarde' : 'Listo'}
          </button>
        </footer>
      </div>
    </div>
    ) : null}

    <ConfirmDialog
      isOpen={Boolean(pendingNoShow)}
      title={pendingNoShow?.title ?? ''}
      message={pendingNoShow?.message ?? ''}
      confirmLabel="Sí, no vino"
      cancelLabel="Volver"
      variant="danger"
      elevated
      isLoading={Boolean(isSavingId && pendingNoShow?.reservation.id === isSavingId)}
      onConfirm={() => {
        if (!pendingNoShow) {
          return
        }

        const reservationId = pendingNoShow.reservation.id
        setPendingNoShow(null)
        void onMarkAttendance(reservationId, 'cancelled')
      }}
      onCancel={() => setPendingNoShow(null)}
    />
    </>
  )
}

export default AttendanceCheckModal
