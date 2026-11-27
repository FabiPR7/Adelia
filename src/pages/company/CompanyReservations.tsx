import { useCallback, useEffect, useMemo, useState } from 'react'
import AttendanceCheckModal from '../../components/AttendanceCheckModal'
import Calendar from '../../components/Calendar'
import ConfirmDialog from '../../components/ConfirmDialog'
import ReservationFormModal from '../../components/ReservationFormModal'
import ReservationList from '../../components/ReservationList'
import ReservationTimeline from '../../components/ReservationTimeline'
import { useAuth } from '../../context/AuthContext'
import { useCompanyDemo } from '../../context/CompanyDemoContext'
import {
  computeReservationCountsByMonth,
  createReservation,
  cancelReservationByRestaurant,
  filterReservationsForDate,
  getFirestoreErrorMessage,
  getReservationsByCompany,
  getTablesByCompany,
  tablesToMeta,
  updateReservation,
  updateReservationStatus,
} from '../../services/firestore'
import { monthBounds } from '../../services/firestoreQuery'
import { syncReservationDeposit } from '../../services/reservationDepositApi'
import { pingCompanyGamification } from '../../services/companyGamification'
import { companyAcceptsReservations } from '../../data/companyReservationMode'
import type { PromotionVisitStatus, Reservation, ReservationFormData } from '../../types'
import type { RestaurantTable } from '../../types'
import {
  dateToTimeInput,
  defaultSchedule,
  formatDateSpanish,
  isPastCalendarDate,
  isReservationStartInPast,
  startOfDay,
} from '../../utils/helpers'
import {
  buildDepositCancelConfirmCopy,
  reservationHasAuthorizedDeposit,
} from '../../utils/reservationDeposit'
import styles from './CompanyReservations.module.css'

interface CompanyReservationsProps {
  companyId: string
  /** Sube cuando se pulsa «+ Nueva reserva» en la barra superior del panel. */
  createSignal?: number
}

function sortReservations(items: Reservation[]) {
  return [...items].sort((a, b) => a.startTime.getTime() - b.startTime.getTime())
}

function CompanyReservations({ companyId, createSignal = 0 }: CompanyReservationsProps) {
  const { company } = useAuth()
  const demo = useCompanyDemo()
  const [selectedDate, setSelectedDate] = useState(new Date())
  const [allReservations, setAllReservations] = useState<Reservation[]>([])
  const [calendarReservations, setCalendarReservations] = useState<Reservation[]>([])
  const [tables, setTables] = useState<RestaurantTable[]>([])
  const [isLoading, setIsLoading] = useState(true)
  const [isRefreshing, setIsRefreshing] = useState(false)
  const [isSaving, setIsSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [modalOpen, setModalOpen] = useState(false)
  const [editingReservation, setEditingReservation] = useState<Reservation | null>(null)
  const [reservationToDelete, setReservationToDelete] = useState<Reservation | null>(null)
  const [isDeleting, setIsDeleting] = useState(false)
  const [calendarOpen, setCalendarOpen] = useState(false)
  const [calendarViewDate, setCalendarViewDate] = useState(new Date())
  const [attendanceHour, setAttendanceHour] = useState<string | null>(null)
  const [attendanceSavingId, setAttendanceSavingId] = useState<string | null>(null)
  const [dismissedAttendanceHours, setDismissedAttendanceHours] = useState<Set<string>>(
    () => new Set(),
  )
  const [attendanceClock, setAttendanceClock] = useState(() => Date.now())
  // Vista de la lista o por mesas; se recuerda en este navegador.
  const [view, setView] = useState<'list' | 'tables'>(() => {
    try {
      return window.localStorage.getItem('adelia:panel-reservas-vista') === 'tables' ? 'tables' : 'list'
    } catch {
      return 'list'
    }
  })
  const changeView = (next: 'list' | 'tables') => {
    setView(next)
    try {
      window.localStorage.setItem('adelia:panel-reservas-vista', next)
    } catch {
      // Sin almacenamiento: no se recuerda, sin más.
    }
  }
  const [pendingDepositCancelForm, setPendingDepositCancelForm] = useState<ReservationFormData | null>(null)

  const durationMinutes = company?.timeSlotMinutes ?? 120
  const acceptsReservations = companyAcceptsReservations(company?.reservationMode)
  const depositCancellationHours = company?.depositCancellationHours ?? null

  const reservations = useMemo(
    () => filterReservationsForDate(allReservations, selectedDate),
    [allReservations, selectedDate],
  )

  const reservationCounts = useMemo(
    () =>
      computeReservationCountsByMonth(
        allReservations,
        selectedDate.getFullYear(),
        selectedDate.getMonth(),
      ),
    [allReservations, selectedDate],
  )

  const tableMeta = useMemo(() => tablesToMeta(tables), [tables])

  const calendarModalCounts = useMemo(
    () =>
      computeReservationCountsByMonth(
        calendarReservations,
        calendarViewDate.getFullYear(),
        calendarViewDate.getMonth(),
      ),
    [calendarReservations, calendarViewDate],
  )

  const shiftSelectedDate = (days: number) => {
    const next = new Date(selectedDate)
    next.setDate(next.getDate() + days)
    setSelectedDate(next)
  }

  const handleSelectDate = (date: Date) => {
    setSelectedDate(date)
    setCalendarOpen(false)
  }

  const selectedMonthKey = `${selectedDate.getFullYear()}-${selectedDate.getMonth()}`

  const loadData = useCallback(async (refresh = false) => {
    if (refresh) {
      setIsRefreshing(true)
    } else {
      setIsLoading(true)
    }

    setError(null)

    try {
      const [year, month] = selectedMonthKey.split('-').map(Number)
      const range = monthBounds(new Date(year, month, 1))
      const [reservationRows, tableRows] = await Promise.all([
        getReservationsByCompany(companyId, { from: range.start, to: range.end, skipCache: refresh }),
        getTablesByCompany(companyId),
      ])

      setAllReservations(reservationRows)
      setCalendarReservations(reservationRows)
      setTables(tableRows)
    } catch (err) {
      setError(getFirestoreErrorMessage(err))
    } finally {
      if (refresh) {
        setIsRefreshing(false)
      } else {
        setIsLoading(false)
      }
    }
  }, [companyId, selectedMonthKey])

  const handleRefresh = () => {
    void loadData(true)
  }

  useEffect(() => {
    void loadData()
  }, [loadData])

  useEffect(() => {
    if (!calendarOpen) {
      return
    }
    const range = monthBounds(calendarViewDate)
    void getReservationsByCompany(companyId, { from: range.start, to: range.end })
      .then(setCalendarReservations)
      .catch(() => undefined)
  }, [calendarOpen, calendarViewDate, companyId])

  useEffect(() => {
    if (calendarOpen) {
      setCalendarViewDate(selectedDate)
    }
  }, [calendarOpen, selectedDate])

  useEffect(() => {
    setDismissedAttendanceHours(new Set())
    setAttendanceHour(null)
  }, [selectedDate])

  useEffect(() => {
    const intervalId = window.setInterval(() => {
      setAttendanceClock(Date.now())
    }, 30000)

    return () => {
      window.clearInterval(intervalId)
    }
  }, [])

  const nextPendingAttendanceHour = useMemo(() => {
    void attendanceClock

    if (startOfDay(selectedDate).getTime() > startOfDay(new Date()).getTime()) {
      return null
    }

    const pendingHours = [
      ...new Set(
        reservations
          .filter((reservation) => reservation.status === 'completed')
          .map((reservation) => dateToTimeInput(reservation.startTime)),
      ),
    ]
      .filter((hour) => isReservationStartInPast(selectedDate, hour))
      .filter((hour) => !dismissedAttendanceHours.has(hour))
      .sort()

    return pendingHours[0] ?? null
  }, [attendanceClock, dismissedAttendanceHours, reservations, selectedDate])

  // Antes la ventana de asistencia se abría sola (una tras otra) al entrar y
  // tapaba el panel. Ahora se abre al pulsar el aviso o una hora de la barra
  // «Control de asistencia»; Inicio también avisa de las pendientes.
  void nextPendingAttendanceHour

  useEffect(() => {
    if (!attendanceHour) {
      return
    }

    const hasPending = reservations.some(
      (reservation) =>
        reservation.status === 'completed' &&
        dateToTimeInput(reservation.startTime) === attendanceHour,
    )

    if (!hasPending) {
      setAttendanceHour(null)
    }
  }, [attendanceHour, reservations])

  const handleDismissAttendance = () => {
    if (attendanceHour) {
      setDismissedAttendanceHours((current) => {
        const next = new Set(current)
        next.add(attendanceHour)
        return next
      })
    }

    setAttendanceHour(null)
  }

  const handleOpenAttendance = (hour: string) => {
    if (!isReservationStartInPast(selectedDate, hour)) {
      return
    }

    setAttendanceHour(hour)
  }

  const handleOpenCreate = () => {
    if (!acceptsReservations || isPastCalendarDate(selectedDate)) {
      return
    }
    setEditingReservation(null)
    setModalOpen(true)
  }

  // «+ Nueva reserva» de la barra superior: abre el mismo formulario que el botón de esta pantalla.
  useEffect(() => {
    if (createSignal > 0 && !demo && acceptsReservations) {
      setSelectedDate((current) => (isPastCalendarDate(current) ? new Date() : current))
      setEditingReservation(null)
      setModalOpen(true)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [createSignal])

  const handleOpenEdit = (reservation: Reservation) => {
    if (isReservationStartInPast(selectedDate, dateToTimeInput(reservation.startTime))) {
      return
    }
    setEditingReservation(reservation)
    setModalOpen(true)
  }

  const handleDelete = (reservation: Reservation) => {
    if (isReservationStartInPast(selectedDate, dateToTimeInput(reservation.startTime))) {
      return
    }
    setReservationToDelete(reservation)
  }

  const handleConfirmDelete = async () => {
    if (!reservationToDelete) {
      return
    }
    // Con fianza hay que pasar por Editar → Cancelar, que gestiona la devolución:
    // se abre directamente (antes se cerraba sin hacer nada ni decir por qué).
    if (reservationToDelete.depositPaymentIntentId) {
      const withDeposit = reservationToDelete
      setReservationToDelete(null)
      setError('Esta reserva tiene fianza: elige «Cancelada» en el estado y guarda para gestionar la devolución.')
      setEditingReservation(withDeposit)
      setModalOpen(true)
      return
    }

    setIsDeleting(true)
    setError(null)

    try {
      // Se cancela (con aviso al cliente), no se borra.
      await cancelReservationByRestaurant(reservationToDelete.id)
      setReservationToDelete(null)
      setAllReservations((current) =>
        current.map((reservation) => (reservation.id === reservationToDelete.id
          ? { ...reservation, status: 'cancelled' as const }
          : reservation)),
      )
    } catch (err) {
      setError(getFirestoreErrorMessage(err))
    } finally {
      setIsDeleting(false)
    }
  }

  const executeSubmit = async (form: ReservationFormData) => {
    if (!editingReservation && isPastCalendarDate(selectedDate)) {
      throw new Error('No se pueden crear reservas en un día anterior.')
    }

    if (
      editingReservation
      && isReservationStartInPast(selectedDate, dateToTimeInput(editingReservation.startTime))
    ) {
      throw new Error('No se puede editar una reserva que ya ha pasado. Usa el control de asistencia.')
    }

    setIsSaving(true)
    setError(null)

    const schedule = company?.schedule ?? defaultSchedule()
    const previousStatus = editingReservation?.status

    try {
      if (editingReservation) {
        const updated = await updateReservation(
          editingReservation.id,
          companyId,
          selectedDate,
          form,
          durationMinutes,
          schedule,
          reservations,
        )

        if (form.status === 'cancelled' && previousStatus !== 'cancelled') {
          try {
            await syncReservationDeposit(companyId, updated.id, 'cancelled')
          } catch (depositError) {
            console.error('Deposit sync error:', depositError)
            setError(
              depositError instanceof Error
                ? depositError.message
                : 'La reserva se actualizó, pero no se pudo gestionar la fianza.',
            )
          }
        }

        setAllReservations((current) =>
          sortReservations(
            current.map((reservation) =>
              reservation.id === updated.id
                ? { ...reservation, ...updated }
                : reservation,
            ),
          ),
        )
      } else {
        const created = await createReservation(
          companyId,
          selectedDate,
          form,
          durationMinutes,
          schedule,
          reservations,
        )

        setAllReservations((current) => sortReservations([...current, created]))
      }

      if (form.status === 'confirmed') {
        pingCompanyGamification()
      }

      setModalOpen(false)
      setPendingDepositCancelForm(null)
    } catch (err) {
      throw err instanceof Error ? err : new Error(getFirestoreErrorMessage(err))
    } finally {
      setIsSaving(false)
    }
  }

  const handleSubmit = async (form: ReservationFormData): Promise<boolean> => {
    if (
      editingReservation
      && form.status === 'cancelled'
      && editingReservation.status !== 'cancelled'
      && reservationHasAuthorizedDeposit(editingReservation)
    ) {
      setPendingDepositCancelForm(form)
      return false
    }

    await executeSubmit(form)
    return true
  }

  const handleMarkAttendance = async (
    reservationId: string,
    status: 'confirmed' | 'cancelled',
    promotionVisitStatus?: PromotionVisitStatus,
  ) => {
    setAttendanceSavingId(reservationId)
    setError(null)

    try {
      await updateReservationStatus(
        reservationId,
        status,
        promotionVisitStatus ? { promotionVisitStatus } : undefined,
      )

      try {
        await syncReservationDeposit(companyId, reservationId, status)
      } catch (depositError) {
        console.error('Deposit sync error:', depositError)
        setError(
          depositError instanceof Error
            ? depositError.message
            : 'La reserva se actualizó, pero no se pudo gestionar la fianza.',
        )
      }

      setAllReservations((current) =>
        sortReservations(
          current.map((reservation) =>
            reservation.id === reservationId
              ? {
                  ...reservation,
                  status,
                  // «No vino» (desde el control de asistencia): se ve como «No vino» sin recargar.
                  ...(status === 'cancelled' ? { noShow: true } : {}),
                  ...(promotionVisitStatus
                    ? { promotionVisitStatus }
                    : {}),
                }
              : reservation,
          ),
        ),
      )
      pingCompanyGamification()
    } catch (err) {
      setError(getFirestoreErrorMessage(err))
    } finally {
      setAttendanceSavingId(null)
    }
  }

  const today = new Date()
  const isToday = selectedDate.toDateString() === today.toDateString()
  const isPastDay = isPastCalendarDate(selectedDate)
  const canCreateReservations = acceptsReservations && !isPastDay && !demo
  const heroLabel = isToday ? 'Hoy' : isPastDay ? 'Día anterior' : 'Día seleccionado'

  return (
    <div className={styles.wrapper}>
      <section className={styles.hero}>
        <div className={styles.heroMain}>
          <div>
            <span className={styles.heroLabel}>{heroLabel}</span>
            <h2>{formatDateSpanish(selectedDate)}</h2>
          </div>
          <div className={styles.mobileDateNav}>
            <button
              type="button"
              className={styles.iconButton}
              onClick={() => shiftSelectedDate(-1)}
              aria-label="Día anterior"
            >
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <path d="M15 6l-6 6 6 6" />
              </svg>
            </button>
            <button
              type="button"
              className={styles.iconButton}
              onClick={() => setCalendarOpen(true)}
              aria-label="Abrir calendario"
            >
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <rect x="3" y="5" width="18" height="16" rx="2" />
                <path d="M8 3v4M16 3v4M3 10h18" />
              </svg>
            </button>
            <button
              type="button"
              className={styles.iconButton}
              onClick={() => shiftSelectedDate(1)}
              aria-label="Día siguiente"
            >
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <path d="M9 6l6 6-6 6" />
              </svg>
            </button>
          </div>
        </div>
        <div className={styles.heroActions}>
          <button
            type="button"
            className={styles.refreshButton}
            onClick={handleRefresh}
            disabled={isLoading || isRefreshing}
            aria-label="Actualizar reservas"
          >
            <svg
              className={isRefreshing ? styles.refreshIconSpinning : undefined}
              viewBox="0 0 24 24"
              aria-hidden="true"
            >
              <path d="M21 12a9 9 0 1 1-2.64-6.36" />
              <path d="M21 3v6h-6" />
            </svg>
            <span>{isRefreshing ? 'Actualizando…' : 'Actualizar'}</span>
          </button>
          <button type="button" className={styles.todayButton} onClick={() => setSelectedDate(new Date())}>
            Ir a hoy
          </button>
          {canCreateReservations ? (
            <button type="button" className={styles.primaryButton} onClick={handleOpenCreate}>
              + Nueva reserva
            </button>
          ) : null}
        </div>
      </section>

      {error && <div className={styles.error}>{error}</div>}
      {!acceptsReservations ? (
        <div className={styles.modeNotice}>
          Este local está en modo sin reservas. No se pueden crear reservas nuevas desde Adelia.
          Puedes cambiarlo en Mi restaurante → Reservas y horario.
        </div>
      ) : isPastDay ? (
        <div className={styles.modeNotice}>
          Estás viendo un día anterior. No se pueden crear ni editar reservas pasadas.
          Si te falta marcar a un cliente, usa el control de asistencia para confirmar o cancelar.
        </div>
      ) : null}

      <div className={styles.layout}>
        <aside className={styles.calendarPane}>
          <Calendar
            selectedDate={selectedDate}
            onSelectDate={handleSelectDate}
            reservationCounts={reservationCounts}
          />
        </aside>

        <div className={styles.listPane}>
          <div className={styles.viewToggle} role="group" aria-label="Vista de reservas">
            <button
              type="button"
              className={view === 'list' ? styles.viewToggleActive : styles.viewToggleButton}
              aria-pressed={view === 'list'}
              onClick={() => changeView('list')}
            >
              Lista
            </button>
            <button
              type="button"
              className={view === 'tables' ? styles.viewToggleActive : styles.viewToggleButton}
              aria-pressed={view === 'tables'}
              onClick={() => changeView('tables')}
            >
              Por mesas
            </button>
          </div>
          {isLoading ? (
            <p className={styles.loading}>Cargando reservas…</p>
          ) : view === 'tables' ? (
            <ReservationTimeline
              reservations={reservations}
              tables={tables}
              onOpen={demo ? undefined : (reservation) => {
                const hour = dateToTimeInput(reservation.startTime)
                if (reservation.status === 'completed' && isReservationStartInPast(selectedDate, hour)) {
                  handleOpenAttendance(hour)
                } else {
                  handleOpenEdit(reservation)
                }
              }}
            />
          ) : (
            <ReservationList
              reservations={reservations}
              tableMeta={tableMeta}
              selectedDate={selectedDate}
              canCreate={canCreateReservations}
              readOnly={demo}
              onAdd={handleOpenCreate}
              onEdit={handleOpenEdit}
              onDelete={handleDelete}
              onOpenAttendance={demo ? undefined : handleOpenAttendance}
            />
          )}
        </div>
      </div>

      {calendarOpen && (
        <div
          className={styles.calendarOverlay}
          onClick={() => setCalendarOpen(false)}
          role="presentation"
        >
          <div
            className={styles.calendarModal}
            onClick={(event) => event.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-label="Seleccionar fecha"
          >
            <Calendar
              selectedDate={selectedDate}
              onSelectDate={handleSelectDate}
              reservationCounts={calendarModalCounts}
              updateSelectionOnMonthNav={false}
              onMonthChange={setCalendarViewDate}
            />
          </div>
        </div>
      )}

      <ReservationFormModal
        isOpen={modalOpen}
        selectedDate={selectedDate}
        tables={tables}
        schedule={company?.schedule ?? defaultSchedule()}
        durationMinutes={durationMinutes}
        dayReservations={reservations}
        reservation={editingReservation}
        isSaving={isSaving}
        depositCancellationHours={depositCancellationHours}
        onClose={() => setModalOpen(false)}
        onSubmit={handleSubmit}
      />

      <AttendanceCheckModal
        isOpen={Boolean(attendanceHour)}
        hour={attendanceHour ?? ''}
        reservations={reservations}
        tableMeta={tableMeta}
        isSavingId={attendanceSavingId}
        depositCancellationHours={depositCancellationHours}
        onDismiss={handleDismissAttendance}
        onMarkAttendance={handleMarkAttendance}
      />

      <ConfirmDialog
        isOpen={Boolean(pendingDepositCancelForm && editingReservation)}
        title="Reserva con fianza"
        message={
          editingReservation
            ? buildDepositCancelConfirmCopy(editingReservation, depositCancellationHours).message
            : ''
        }
        confirmLabel="Sí, cancelar"
        cancelLabel="Volver"
        variant="danger"
        elevated
        isLoading={isSaving}
        onConfirm={() => {
          if (!pendingDepositCancelForm) {
            return
          }

          void executeSubmit(pendingDepositCancelForm).catch((err) => {
            setError(err instanceof Error ? err.message : getFirestoreErrorMessage(err))
          })
        }}
        onCancel={() => setPendingDepositCancelForm(null)}
      />

      <ConfirmDialog
        isOpen={Boolean(reservationToDelete)}
        title="Cancelar reserva"
        message={reservationToDelete?.depositPaymentIntentId
          ? 'Esta reserva tiene fianza: cancélala desde Editar para gestionar la devolución.'
          : 'Se avisará al cliente (y a sus invitados) de que has cancelado la reserva. No pierde XP por ello.'}
        confirmLabel="Sí, cancelar"
        cancelLabel="Volver"
        variant="danger"
        isLoading={isDeleting}
        onConfirm={() => void handleConfirmDelete()}
        onCancel={() => setReservationToDelete(null)}
      />
    </div>
  )
}

export default CompanyReservations
