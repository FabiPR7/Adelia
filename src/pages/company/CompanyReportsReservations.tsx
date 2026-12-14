import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  CalendarCheck,
  CalendarDays,
  CalendarX,
  ChartColumn,
  CircleCheck,
  CircleX,
  Clock3,
  CreditCard,
  Undo2,
  Clock,
  PieChart,
  TrendingUp,
  UsersRound,
} from 'lucide-react'
import ReservationHourSlotsChart from '../../components/reports/ReservationHourSlotsChart'
import ReservationStatusDonut from '../../components/reports/ReservationStatusDonut'
import ReservationTrendChart from '../../components/reports/ReservationTrendChart'
import ReservationWeekdayChart from '../../components/reports/ReservationWeekdayChart'
import SortableTh from '../../components/reports/SortableTh'
import {
  ChartsGrid,
  computeDelta,
  EmptyState,
  formatNumber,
  KpiCard,
  KpiGrid,
  LoadingState,
  previousPeriodConfig,
  previousPeriodLabel,
  ReportCard,
  ReportHeader,
  ReportPeriodBar,
  reportStyles as styles,
  TableCard,
} from '../../components/reports/ReportKit'
import { getFirestoreErrorMessage } from '../../services/firestoreErrors'
import {
  fetchReservationsForReports,
  fetchReservationSummaryForReports,
  type ReportPeriodQuery,
  type ReservationPeriodSummary,
} from '../../services/companyReports'
import { reportYearOptions } from '../../services/firestoreQuery'
import type { Reservation } from '../../types'
import { formatTimeSpanish } from '../../utils/helpers'
import { DEPOSIT_OUTCOME_LABEL, formatEuros, summarizeDeposits, type DepositOutcome } from '../../utils/depositReport'
import { downloadExcelFile, formatExcelDate, formatExcelDateTime } from '../../utils/exportSpreadsheet'
import {
  compareDates,
  compareNumbers,
  compareStrings,
  nextSortState,
  type SortState,
} from '../../utils/tableSort'
import {
  computeHourSlotChartData,
  computeStatusDistribution,
  computeTrendChartData,
  computeWeekdayChartData,
  filterReservationsInRange,
  formatReportPeriodLabel,
  getReportDateRange,
  isOngoingPeriod,
  reportStatusKind,
  type ReportPeriodConfig,
  type ReportStatusKind,
} from '../../utils/reservationReports'

type ReservationSortKey = 'name' | 'startTime' | 'pax' | 'createdAt'

const RESERVATION_SORT_DEFAULTS: Record<ReservationSortKey, SortState['direction']> = {
  name: 'asc',
  startTime: 'desc',
  pax: 'desc',
  createdAt: 'desc',
}

const PAGE_STEP = 50

interface CompanyReportsReservationsProps {
  companyId: string
}

const STATUS_CHIP: Record<ReportStatusKind, { label: string; className: string }> = {
  attended: { label: 'Asistió', className: styles.chipOk },
  pending: { label: 'Por marcar', className: styles.chipWarn },
  upcoming: { label: 'Próxima', className: styles.chipInfo },
  cancelled: { label: 'Cancelada', className: styles.chipMuted },
  noShow: { label: 'No vino', className: styles.chipBad },
}

const DEPOSIT_CHIP: Record<DepositOutcome, string> = {
  captured: styles.chipOk,
  held: styles.chipInfo,
  released: styles.chipMuted,
  failed: styles.chipBad,
}

/** Estado como lo entiende el local (el servidor guarda las activas como `completed`). */
function reservationStatus(reservation: Reservation, now: number): { label: string; className: string } {
  return STATUS_CHIP[reportStatusKind(reservation, now)]
}

/** Fecha corta para la tabla («sáb 14 nov 2026»): la larga ensanchaba la tabla en el móvil. */
const shortDate = new Intl.DateTimeFormat('es-ES', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })
function formatShortDate(date: Date): string {
  return shortDate.format(date).replace(/\./g, '').replace(/,/g, '')
}

function periodQuery(config: ReportPeriodConfig): ReportPeriodQuery {
  if (config.granularity === 'monthly') return { year: config.year, month: config.month }
  if (config.granularity === 'quarterly') return { year: config.year, quarter: config.quarter }
  return { year: config.year }
}

function configKey(config: ReportPeriodConfig): string {
  const { year } = config
  if (config.granularity === 'monthly') return `m:${year}:${config.month}`
  if (config.granularity === 'quarterly') return `q:${year}:${config.quarter}`
  return `y:${year}`
}

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean)
  return ((parts[0]?.[0] ?? '?') + (parts[1]?.[0] ?? '')).toUpperCase()
}

function summarize(list: Reservation[], nowMs: number) {
  const cancelled = list.filter((row) => row.status === 'cancelled')
  const attended = list.filter((row) => row.status === 'confirmed')
  const pax = list.filter((row) => row.status !== 'cancelled').reduce((sum, row) => sum + (row.pax || 0), 0)
  return {
    total: list.length,
    attended: attended.length,
    cancelled: cancelled.length,
    noShows: cancelled.filter((row) => row.noShow).length,
    pax,
    /** Las que ya han pasado (las próximas aún no pueden haber asistido). */
    past: list.filter((row) => row.startTime.getTime() <= nowMs).length,
    pending: list.filter((row) => reportStatusKind(row, nowMs) === 'pending').length,
  }
}

function CompanyReportsReservations({ companyId }: CompanyReportsReservationsProps) {
  const now = new Date()
  const [config, setConfig] = useState<ReportPeriodConfig>({
    granularity: 'monthly',
    year: now.getFullYear(),
    month: now.getMonth() + 1,
    quarter: Math.floor(now.getMonth() / 3) + 1,
  })
  const [reservations, setReservations] = useState<Reservation[]>([])
  const [previous, setPrevious] = useState<ReservationPeriodSummary | null>(null)
  // De qué periodo son los datos cargados: mientras llega otro, no se mezclan.
  const [loadedKey, setLoadedKey] = useState<string | null>(null)
  const [truncated, setTruncated] = useState(false)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const requestRef = useRef(0)
  const [sort, setSort] = useState<SortState>({ key: 'startTime', direction: 'desc' })
  const [query, setQuery] = useState('')
  const [visibleCount, setVisibleCount] = useState(PAGE_STEP)

  const loadReservations = useCallback(async (fresh = false) => {
    // Si se cambia de periodo antes de que llegue la respuesta, solo vale la última.
    const requestId = requestRef.current + 1
    requestRef.current = requestId
    setLoading(true)
    setError(null)

    try {
      // Se leen solo las reservas del periodo elegido. Para comparar con el anterior
      // bastan sus cifras (recuentos en el servidor), sin leer sus reservas.
      const previousConfig = previousPeriodConfig(config, { acrossYears: true })
      const [currentData, previousSummary] = await Promise.all([
        fetchReservationsForReports(companyId, periodQuery(config), { fresh }),
        previousConfig ? fetchReservationSummaryForReports(companyId, periodQuery(previousConfig), { fresh }) : null,
      ])
      if (requestId !== requestRef.current) return
      setReservations(currentData.reservations)
      setTruncated(currentData.truncated)
      setPrevious(previousSummary)
      setLoadedKey(configKey(config))
    } catch (err) {
      if (requestId !== requestRef.current) return
      setError(getFirestoreErrorMessage(err))
    } finally {
      if (requestId === requestRef.current) setLoading(false)
    }
  }, [companyId, config])

  useEffect(() => {
    void loadReservations()
  }, [loadReservations])

  useEffect(() => {
    setVisibleCount(PAGE_STEP)
  }, [config, query, sort])

  const availableYears = useMemo(() => reportYearOptions(), [])

  const periodReservations = useMemo(
    () => filterReservationsInRange(reservations, getReportDateRange(config)),
    [reservations, config],
  )

  const ready = loadedKey === configKey(config)
  // La hora de «ahora» se fija al cargar: así las cifras no cambian solas entre pintadas.
  const nowMs = useMemo(() => Date.now(), [reservations])
  const current = useMemo(() => summarize(periodReservations, nowMs), [periodReservations, nowMs])

  const trendData = useMemo(() => computeTrendChartData(periodReservations, config, nowMs), [periodReservations, config, nowMs])
  const statusData = useMemo(() => computeStatusDistribution(periodReservations, nowMs), [periodReservations, nowMs])
  const weekdayData = useMemo(() => computeWeekdayChartData(periodReservations), [periodReservations])
  const hourSlotData = useMemo(() => computeHourSlotChartData(periodReservations), [periodReservations])

  const busiestDay = useMemo(() => {
    let bestIndex = -1
    weekdayData.values.forEach((value, index) => {
      if (value > 0 && (bestIndex === -1 || value > weekdayData.values[bestIndex])) bestIndex = index
    })
    const fullNames = ['lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado', 'domingo']
    return bestIndex >= 0 ? fullNames[bestIndex] ?? weekdayData.labels[bestIndex] : null
  }, [weekdayData])

  // Fianzas del periodo: lo que el local ha cobrado, lo retenido y lo devuelto.
  const deposits = useMemo(() => summarizeDeposits(periodReservations), [periodReservations])
  const hasDeposits = deposits.rows.length > 0

  const filteredList = useMemo(() => {
    const normalized = query.trim().toLowerCase()
    const list = normalized
      ? periodReservations.filter((row) =>
        `${row.clientName} ${row.clientEmail} ${row.clientPhone}`.toLowerCase().includes(normalized))
      : [...periodReservations]

    list.sort((left, right) => {
      switch (sort.key as ReservationSortKey) {
        case 'name':
          return compareStrings(left.clientName, right.clientName, sort.direction)
        case 'pax':
          return compareNumbers(left.pax, right.pax, sort.direction)
        case 'createdAt':
          return compareDates(left.createdAt, right.createdAt, sort.direction)
        case 'startTime':
        default:
          return compareDates(left.startTime, right.startTime, sort.direction)
      }
    })

    return list
  }, [periodReservations, query, sort])

  const handleSort = useCallback((key: string) => {
    setSort((currentSort) => nextSortState(
      currentSort,
      key,
      RESERVATION_SORT_DEFAULTS[key as ReservationSortKey] ?? 'asc',
    ))
  }, [])

  const periodLabel = formatReportPeriodLabel(config)
  const prevLabel = previousPeriodLabel(config)
  const ongoing = isOngoingPeriod(config, new Date(nowMs))
  const pct = (value: number, of = current.total) => (of > 0 ? Math.round((value / of) * 100) : 0)
  const activeCount = current.total - current.cancelled

  const handleDownload = () => {
    downloadExcelFile(
      `reservas-${periodLabel.replaceAll(' ', '-')}.csv`,
      ['Cliente', 'Email', 'Teléfono', 'Fecha reserva', 'Hora', 'Comensales', 'Estado', 'Creada el'],
      filteredList.map((reservation) => [
        reservation.clientName,
        reservation.clientEmail,
        reservation.clientPhone,
        formatExcelDate(reservation.startTime),
        formatTimeSpanish(reservation.startTime),
        reservation.pax,
        reservationStatus(reservation, nowMs).label,
        formatExcelDateTime(reservation.createdAt),
      ]),
    )
  }

  const handleDepositsDownload = () => {
    downloadExcelFile(
      `fianzas-${periodLabel.replaceAll(' ', '-')}.csv`,
      ['Cliente', 'Email', 'Fecha reserva', 'Hora', 'Fianza (€)', 'Estado', 'Motivo'],
      deposits.rows.map((row) => [
        row.reservation.clientName,
        row.reservation.clientEmail,
        formatExcelDate(row.reservation.startTime),
        formatTimeSpanish(row.reservation.startTime),
        (row.cents / 100).toFixed(2).replace('.', ','),
        DEPOSIT_OUTCOME_LABEL[row.outcome],
        row.reason,
      ]),
    )
  }

  return (
    <div className={styles.page}>
      <ReportHeader
        title="Informe de reservas"
        subtitle="Cuántas reservas recibes, cuántas se cumplen y cuándo tienes más demanda."
      />

      <ReportPeriodBar
        config={config}
        years={availableYears}
        periodLabel={periodLabel}
        loading={loading}
        onChange={setConfig}
        onRefresh={() => void loadReservations(true)}
      />

      {error ? <div className={styles.error} role="alert">{error}</div> : null}
      {ready && truncated ? (
        <div className={styles.error} role="status">
          Este periodo tiene más de 10.000 reservas y solo se cuentan las primeras.
          {config.granularity === 'monthly' ? null : ' Elige un periodo más corto (mes o trimestre) para ver las cifras completas.'}
        </div>
      ) : null}

      {!ready ? (
        error ? null : <LoadingState />
      ) : (
        <>
          <KpiGrid columns={4}>
            <KpiCard
              icon={CalendarDays}
              label="Reservas"
              value={formatNumber(current.total)}
              delta={computeDelta(current.total, previous?.total)}
              deltaLabel={prevLabel}
              hint={ongoing
                ? `El periodo aún no ha terminado: ${previous ? 'la comparación cambiará' : 'las cifras pueden cambiar'}.`
                : previous ? `vs. ${prevLabel}` : undefined}
              tone="info"
            />
            <KpiCard
              icon={UsersRound}
              label="Comensales"
              value={formatNumber(current.pax)}
              delta={computeDelta(current.pax, previous?.pax)}
              deltaLabel={prevLabel}
              hint={activeCount > 0
                ? `${formatNumber(current.pax / activeCount, 1)} de media por reserva`
                : undefined}
            />
            <KpiCard
              icon={CircleCheck}
              label="Asistieron"
              value={formatNumber(current.attended)}
              /* % de las que ya han pasado: las próximas aún no pueden haber venido. */
              suffix={current.past ? `· ${pct(current.attended, current.past)} %` : undefined}
              delta={computeDelta(current.attended, previous?.attended)}
              deltaLabel={prevLabel}
              hint={current.pending > 0
                ? `${current.pending} sin marcar si vinieron`
                : current.past < current.total ? `de las ${current.past} que ya han pasado` : undefined}
              tone="good"
            />
            <KpiCard
              icon={CalendarX}
              label="Canceladas"
              value={formatNumber(current.cancelled)}
              suffix={current.total ? `· ${pct(current.cancelled)} %` : undefined}
              delta={computeDelta(current.cancelled, previous?.cancelled, true)}
              deltaLabel={prevLabel}
              hint={current.noShows > 0 ? `${current.noShows} ${current.noShows === 1 ? 'no vino' : 'no vinieron'}` : undefined}
              tone={current.cancelled > 0 ? 'bad' : 'default'}
            />
          </KpiGrid>

          <ChartsGrid>
            <ReportCard
              wide
              icon={TrendingUp}
              title="Evolución"
              subtitle={`Reservas por estado · ${periodLabel}`}
            >
              <ReservationTrendChart data={trendData} />
            </ReportCard>
            <ReportCard icon={PieChart} title="Estados" subtitle="Cómo terminan las reservas del periodo">
              <ReservationStatusDonut data={statusData} />
            </ReportCard>
            <ReportCard
              icon={CalendarCheck}
              title="Días con más reservas"
              subtitle={busiestDay ? `El día más fuerte es el ${busiestDay}` : 'Qué días concentran la demanda'}
            >
              <ReservationWeekdayChart data={weekdayData} />
            </ReportCard>
            <ReportCard
              wide
              icon={Clock}
              title="Franjas horarias"
              subtitle={`En bloques de 2 horas · ${periodLabel}`}
            >
              <ReservationHourSlotsChart data={hourSlotData} />
            </ReportCard>
          </ChartsGrid>

          {hasDeposits ? (
            <>
              <KpiGrid columns={4}>
                <KpiCard
                  icon={CreditCard}
                  label="Fianzas cobradas"
                  value={formatEuros(deposits.captured.cents)}
                  suffix={`· ${deposits.captured.count}`}
                  hint="Por no venir o cancelar tarde"
                  tone="good"
                />
                <KpiCard
                  icon={Clock3}
                  label="Retenidas ahora"
                  value={formatEuros(deposits.held.cents)}
                  suffix={`· ${deposits.held.count}`}
                  hint="En la tarjeta del cliente hasta que pase la reserva"
                  tone="info"
                />
                <KpiCard
                  icon={Undo2}
                  label="Devueltas"
                  value={formatEuros(deposits.released.cents)}
                  suffix={`· ${deposits.released.count}`}
                  hint="Vino o canceló a tiempo: no se le cobra"
                />
                <KpiCard
                  icon={CircleX}
                  label="No se pudieron cobrar"
                  value={formatEuros(deposits.failed.cents)}
                  suffix={`· ${deposits.failed.count}`}
                  hint={deposits.failed.count > 0 ? 'Revísalas en tu panel de Stripe' : undefined}
                  tone={deposits.failed.count > 0 ? 'bad' : 'default'}
                />
              </KpiGrid>

              <TableCard
                title="Fianzas del periodo"
                meta={`${deposits.rows.length} ${deposits.rows.length === 1 ? 'fianza' : 'fianzas'} · ${periodLabel}`}
                onDownload={handleDepositsDownload}
              >
                <div className={styles.tableWrap}>
                  <table className={styles.table}>
                    <thead>
                      <tr>
                        <th scope="col">Cliente</th>
                        <th scope="col">Reserva</th>
                        <th scope="col">Fianza</th>
                        <th scope="col">Estado</th>
                        <th scope="col">Motivo</th>
                      </tr>
                    </thead>
                    <tbody>
                      {deposits.rows.map((row) => (
                        <tr key={row.reservation.id}>
                          <td>
                            <span className={styles.personText}>
                              <strong title={row.reservation.clientName}>{row.reservation.clientName || 'Cliente'}</strong>
                              {row.reservation.clientEmail ? <span>{row.reservation.clientEmail}</span> : null}
                            </span>
                          </td>
                          <td className={styles.nowrap}>
                            {formatShortDate(row.reservation.startTime)} · {formatTimeSpanish(row.reservation.startTime)}
                          </td>
                          <td className={styles.nowrap}><strong>{formatEuros(row.cents)}</strong></td>
                          <td><span className={`${styles.chip} ${DEPOSIT_CHIP[row.outcome]}`}>{DEPOSIT_OUTCOME_LABEL[row.outcome]}</span></td>
                          <td className={styles.muted}>{row.reason}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </TableCard>
            </>
          ) : null}

          <TableCard
            title="Reservas del periodo"
            meta={`${filteredList.length} ${filteredList.length === 1 ? 'reserva' : 'reservas'} · ${periodLabel}`}
            search={{ value: query, onChange: setQuery, placeholder: 'Buscar cliente, correo o teléfono' }}
            onDownload={handleDownload}
            downloadDisabled={filteredList.length === 0}
            footer={filteredList.length > visibleCount ? (
              <>
                <span>Mostrando {visibleCount} de {filteredList.length}</span>
                <button
                  type="button"
                  className={styles.secondaryButton}
                  onClick={() => setVisibleCount((count) => count + PAGE_STEP)}
                >
                  Mostrar más
                </button>
              </>
            ) : undefined}
          >
            {filteredList.length === 0 ? (
              <EmptyState
                icon={ChartColumn}
                title={query.trim() ? 'Ninguna reserva coincide' : 'Sin reservas en este periodo'}
                text={query.trim() ? undefined : 'Prueba con otro mes, trimestre o año.'}
              />
            ) : (
              <div className={styles.tableWrap}>
                <table className={styles.table}>
                  <thead>
                    <tr>
                      <SortableTh label="Cliente" sortKey="name" sort={sort} onSort={handleSort} />
                      <SortableTh label="Fecha" sortKey="startTime" sort={sort} onSort={handleSort} />
                      <th scope="col">Hora</th>
                      <SortableTh label="Pers." sortKey="pax" sort={sort} onSort={handleSort} />
                      <th scope="col">Estado</th>
                      <SortableTh label="Hecha el" sortKey="createdAt" sort={sort} onSort={handleSort} />
                    </tr>
                  </thead>
                  <tbody>
                    {filteredList.slice(0, visibleCount).map((reservation) => {
                      const status = reservationStatus(reservation, nowMs)
                      return (
                        <tr key={reservation.id}>
                          <td>
                            <span className={styles.personCell}>
                              <span className={styles.avatar} aria-hidden="true">{initials(reservation.clientName)}</span>
                              <span className={styles.personText}>
                                <strong title={reservation.clientName}>{reservation.clientName || 'Cliente'}</strong>
                                {reservation.clientEmail ? <span>{reservation.clientEmail}</span> : null}
                              </span>
                            </span>
                          </td>
                          <td className={styles.nowrap}>{formatShortDate(reservation.startTime)}</td>
                          <td className={styles.nowrap}>{formatTimeSpanish(reservation.startTime)}</td>
                          <td>{reservation.pax}</td>
                          <td><span className={`${styles.chip} ${status.className}`}>{status.label}</span></td>
                          <td className={`${styles.nowrap} ${styles.muted}`}>
                            {formatShortDate(reservation.createdAt)}
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </TableCard>
        </>
      )}
    </div>
  )
}

export default CompanyReportsReservations
