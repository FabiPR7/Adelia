import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { CalendarClock, Hourglass, Repeat, Sparkles, TrendingUp, UserPlus, Users, UsersRound } from 'lucide-react'
import ClientRetentionChart from '../../components/reports/ClientRetentionChart'
import ClientTrendChart from '../../components/reports/ClientTrendChart'
import ReservationWeekdayChart from '../../components/reports/ReservationWeekdayChart'
import SortableTh from '../../components/reports/SortableTh'
import {
  ChartsGrid,
  computeDelta,
  EmptyState,
  formatNumber,
  InlineBar,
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
import { reportYearOptions } from '../../services/firestoreQuery'
import { fetchClientHistoryForReports, fetchYearReservationsForReports } from '../../services/companyReports'
import type { Reservation } from '../../types'
import {
  compareDates,
  compareNumbers,
  compareStrings,
  nextSortState,
  type SortState,
} from '../../utils/tableSort'
import {
  buildFirstVisitMap,
  computeClientKpis,
  computeClientTrendData,
  computeClientsDirectory,
  computeRecencyData,
  computeRetentionData,
  computeVisitFrequencyData,
  filterReservationsInRange,
  formatReportPeriodLabel,
  getReportDateRange,
  isVisit,
  type ClientHistory,
  type ReportPeriodConfig,
} from '../../utils/clientReports'
import { downloadExcelFile, formatExcelDate } from '../../utils/exportSpreadsheet'

type ClientSortKey = 'name' | 'visits' | 'totalPax' | 'firstVisit' | 'lastVisit'

const CLIENT_SORT_DEFAULTS: Record<ClientSortKey, SortState['direction']> = {
  name: 'asc',
  visits: 'desc',
  totalPax: 'desc',
  firstVisit: 'desc',
  lastVisit: 'desc',
}

const PAGE_STEP = 50

interface CompanyReportsClientsProps {
  companyId: string
}

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean)
  return ((parts[0]?.[0] ?? '?') + (parts[1]?.[0] ?? '')).toUpperCase()
}

/** Fecha corta para la tabla («sáb 14 nov 2026»): la larga la ensanchaba en el móvil. */
const shortDate = new Intl.DateTimeFormat('es-ES', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })
function formatShortDate(date: Date): string {
  return shortDate.format(date).replace(/\./g, '').replace(/,/g, '')
}

function CompanyReportsClients({ companyId }: CompanyReportsClientsProps) {
  const now = new Date()
  const [config, setConfig] = useState<ReportPeriodConfig>({
    granularity: 'monthly',
    year: now.getFullYear(),
    month: now.getMonth() + 1,
    quarter: Math.floor(now.getMonth() / 3) + 1,
  })
  const [reservations, setReservations] = useState<Reservation[]>([])
  const [history, setHistory] = useState<ClientHistory | undefined>(undefined)
  const [historyReady, setHistoryReady] = useState(true)
  // De qué año son los datos cargados: mientras llega otro, no se enseñan mezclados.
  const [loadedYear, setLoadedYear] = useState<number | null>(null)
  const [loadedAt, setLoadedAt] = useState(() => Date.now())
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [sort, setSort] = useState<SortState>({ key: 'lastVisit', direction: 'desc' })
  const [query, setQuery] = useState('')
  const [visibleCount, setVisibleCount] = useState(PAGE_STEP)
  const [truncated, setTruncated] = useState(false)
  const requestRef = useRef(0)

  const loadReservations = useCallback(async (fresh = false) => {
    const requestId = requestRef.current + 1
    requestRef.current = requestId
    setLoading(true)
    setError(null)

    try {
      // El año entero lo lee el servidor (sin el tope de 800 y guardado 5 minutos);
      // los años anteriores, del libro de cuentas del local (solo primera y última visita).
      const [data, past] = await Promise.all([
        fetchYearReservationsForReports(companyId, config.year, { fresh }),
        fetchClientHistoryForReports(companyId, config.year, { fresh })
          .catch(() => ({ ready: false, clients: new Map<string, { first: number; last: number }>() })),
      ])
      if (requestId !== requestRef.current) return
      setReservations(data.reservations)
      setTruncated(data.truncated)
      setHistory(past.clients)
      setHistoryReady(past.ready)
      setLoadedAt(Date.now())
      setLoadedYear(config.year)
    } catch (err) {
      if (requestId !== requestRef.current) return
      setError(getFirestoreErrorMessage(err))
    } finally {
      if (requestId === requestRef.current) setLoading(false)
    }
  }, [companyId, config.year])

  useEffect(() => {
    void loadReservations()
  }, [loadReservations])

  useEffect(() => {
    setVisibleCount(PAGE_STEP)
  }, [query, sort, config.year])

  const availableYears = useMemo(() => reportYearOptions(), [])
  const ready = loadedYear === config.year

  // Solo cuentan las visitas: ni canceladas ni las que aún no han llegado.
  const visits = useMemo(() => reservations.filter((row) => isVisit(row, loadedAt)), [reservations, loadedAt])
  const firstVisitMap = useMemo(() => buildFirstVisitMap(visits, history), [visits, history])
  const periodVisits = useMemo(
    () => filterReservationsInRange(visits, getReportDateRange(config)),
    [visits, config],
  )
  // Referencia para «última visita»: el final del periodo o ahora, lo que llegue antes.
  const referenceDate = useMemo(() => {
    const end = getReportDateRange(config).end
    return end.getTime() > loadedAt ? new Date(loadedAt) : end
  }, [config, loadedAt])

  const kpis = useMemo(
    () => computeClientKpis(periodVisits, firstVisitMap, config),
    [periodVisits, firstVisitMap, config],
  )

  const previousConfig = previousPeriodConfig(config)
  const previousKpis = useMemo(() => {
    if (!previousConfig) {
      return null
    }
    const prevVisits = filterReservationsInRange(visits, getReportDateRange(previousConfig))
    return computeClientKpis(prevVisits, firstVisitMap, previousConfig)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visits, firstVisitMap, previousConfig?.granularity, previousConfig?.month, previousConfig?.quarter, previousConfig?.year])

  const trendData = useMemo(
    () => computeClientTrendData(periodVisits, firstVisitMap, config),
    [periodVisits, firstVisitMap, config],
  )
  const frequencyData = useMemo(() => computeVisitFrequencyData(periodVisits), [periodVisits])
  const retentionData = useMemo(
    () => computeRetentionData(visits, firstVisitMap, config, loadedAt),
    [visits, firstVisitMap, config, loadedAt],
  )
  const recencyData = useMemo(
    () => computeRecencyData(visits, history, firstVisitMap, referenceDate),
    [visits, history, firstVisitMap, referenceDate],
  )
  const clientsDirectory = useMemo(() => computeClientsDirectory(visits, firstVisitMap), [visits, firstVisitMap])

  const maxVisits = useMemo(
    () => Math.max(1, ...clientsDirectory.map((client) => client.visits)),
    [clientsDirectory],
  )

  const sortedClientsList = useMemo(() => {
    const normalized = query.trim().toLowerCase()
    const list = normalized
      ? clientsDirectory.filter((client) =>
        `${client.name} ${client.email} ${client.phone}`.toLowerCase().includes(normalized))
      : [...clientsDirectory]

    list.sort((left, right) => {
      switch (sort.key as ClientSortKey) {
        case 'name':
          return compareStrings(left.name, right.name, sort.direction)
        case 'visits':
          return compareNumbers(left.visits, right.visits, sort.direction)
        case 'totalPax':
          return compareNumbers(left.totalPax, right.totalPax, sort.direction)
        case 'firstVisit':
          return compareDates(left.firstVisit, right.firstVisit, sort.direction)
        case 'lastVisit':
        default:
          return compareDates(left.lastVisit, right.lastVisit, sort.direction)
      }
    })

    return list
  }, [clientsDirectory, sort, query])

  const handleClientSort = useCallback((key: string) => {
    setSort((current) => nextSortState(current, key, CLIENT_SORT_DEFAULTS[key as ClientSortKey] ?? 'asc'))
  }, [])

  const periodLabel = formatReportPeriodLabel(config)
  const prevLabel = previousPeriodLabel(config)
  const repeatRate = kpis.total > 0 ? Math.round((kpis.recurring / kpis.total) * 100) : 0
  const prevRepeatRate = previousKpis && previousKpis.total > 0
    ? Math.round((previousKpis.recurring / previousKpis.total) * 100)
    : null

  const handleDownloadClients = () => {
    downloadExcelFile(
      `clientes-${config.year}.csv`,
      ['Nombre', 'Email', 'Teléfono', `Visitas en ${config.year}`, 'Comensales', 'Primera visita', 'Última visita'],
      sortedClientsList.map((client) => [
        client.name,
        client.email,
        client.phone,
        client.visits,
        client.totalPax,
        formatExcelDate(client.firstVisit),
        formatExcelDate(client.lastVisit),
      ]),
    )
  }

  return (
    <div className={styles.page}>
      <ReportHeader
        title="Informe de clientes"
        subtitle="Quién viene por primera vez y quién repite. Solo cuentan las visitas: ni las reservas canceladas ni las que aún no han llegado."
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
          Este año tiene más de 10.000 reservas y solo se cuentan las primeras. Escríbenos y lo
          ampliamos para tu local.
        </div>
      ) : null}
      {ready && !historyReady ? (
        <div className={styles.error} role="status">
          Aún no tenemos el historial de años anteriores: los clientes que venían antes de {config.year} pueden
          salir como nuevos.
        </div>
      ) : null}

      {!ready ? (
        error ? null : <LoadingState />
      ) : (
        <>
          <KpiGrid columns={4}>
            <KpiCard
              icon={Users}
              label="Clientes"
              value={formatNumber(kpis.total)}
              delta={computeDelta(kpis.total, previousKpis?.total)}
              deltaLabel={prevLabel}
              hint={previousKpis ? `vs. ${prevLabel}` : 'que vinieron en el periodo'}
              tone="info"
            />
            <KpiCard
              icon={UserPlus}
              label="Nuevos"
              value={formatNumber(kpis.newClients)}
              delta={computeDelta(kpis.newClients, previousKpis?.newClients)}
              deltaLabel={prevLabel}
              hint="primera vez en tu local"
              tone="good"
            />
            <KpiCard
              icon={Repeat}
              label="Recurrentes"
              value={formatNumber(kpis.recurring)}
              delta={computeDelta(kpis.recurring, previousKpis?.recurring)}
              deltaLabel={prevLabel}
              hint="ya habían venido antes"
            />
            <KpiCard
              icon={Sparkles}
              label="Tasa de repetición"
              value={repeatRate}
              suffix="%"
              delta={prevRepeatRate != null ? computeDelta(repeatRate, prevRepeatRate) : null}
              deltaLabel={prevLabel}
              hint="de los clientes ya habían venido"
              tone="warn"
            />
          </KpiGrid>

          <ChartsGrid>
            <ReportCard
              wide
              icon={TrendingUp}
              title="Entrada de clientes"
              subtitle={`Quién viene por primera vez y quién repite · ${periodLabel}`}
            >
              <ClientTrendChart data={trendData} />
            </ReportCard>
            <ReportCard icon={UsersRound} title="Frecuencia de visita" subtitle="Cuántas veces vino cada cliente en el periodo">
              <ReservationWeekdayChart data={frequencyData} emptyLabel="Nadie ha venido aún en este periodo" />
            </ReportCard>
            <ReportCard icon={Hourglass} title="Última visita" subtitle="Cuánto hace que vino cada cliente que ya te conocía">
              <ReservationWeekdayChart data={recencyData} emptyLabel="Aún no hay clientes de antes" />
            </ReportCard>
            <ReportCard
              wide
              icon={CalendarClock}
              title="Retención mes a mes"
              subtitle={`Clientes nuevos de un mes y cuántos volvieron el mes siguiente · ${periodLabel}`}
            >
              <ClientRetentionChart data={retentionData} />
            </ReportCard>
          </ChartsGrid>

          <TableCard
            title="Clientes del año"
            meta={`${sortedClientsList.length} ${sortedClientsList.length === 1 ? 'cliente' : 'clientes'} que vinieron en ${config.year}`}
            search={{ value: query, onChange: setQuery, placeholder: 'Buscar cliente, correo o teléfono' }}
            onDownload={handleDownloadClients}
            downloadDisabled={sortedClientsList.length === 0}
            footer={sortedClientsList.length > visibleCount ? (
              <>
                <span>Mostrando {visibleCount} de {sortedClientsList.length}</span>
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
            {sortedClientsList.length === 0 ? (
              <EmptyState
                icon={Users}
                title={query.trim() ? 'Ningún cliente coincide' : 'Aún no ha venido nadie este año'}
              />
            ) : (
              <div className={styles.tableWrap}>
                <table className={styles.table}>
                  <thead>
                    <tr>
                      <SortableTh label="Cliente" sortKey="name" sort={sort} onSort={handleClientSort} />
                      <th scope="col">Teléfono</th>
                      <SortableTh label="Visitas" sortKey="visits" sort={sort} onSort={handleClientSort} />
                      <SortableTh label="Comensales" sortKey="totalPax" sort={sort} onSort={handleClientSort} />
                      <SortableTh label="Primera visita" sortKey="firstVisit" sort={sort} onSort={handleClientSort} />
                      <SortableTh label="Última visita" sortKey="lastVisit" sort={sort} onSort={handleClientSort} />
                    </tr>
                  </thead>
                  <tbody>
                    {sortedClientsList.slice(0, visibleCount).map((client) => (
                      <tr key={client.key}>
                        <td>
                          <span className={styles.personCell}>
                            <span className={styles.avatar} aria-hidden="true">{initials(client.name)}</span>
                            <span className={styles.personText}>
                              <strong title={client.name}>{client.name}</strong>
                              {client.email ? <span>{client.email}</span> : null}
                            </span>
                          </span>
                        </td>
                        <td className={`${styles.nowrap} ${styles.muted}`}>{client.phone || '—'}</td>
                        <td>
                          <span className={styles.personCell} style={{ minWidth: '8rem' }}>
                            <strong>{client.visits}</strong>
                            <InlineBar value={client.visits} max={maxVisits} />
                          </span>
                        </td>
                        <td>{client.totalPax}</td>
                        <td className={`${styles.nowrap} ${styles.muted}`}>{formatShortDate(client.firstVisit)}</td>
                        <td className={styles.nowrap}>{formatShortDate(client.lastVisit)}</td>
                      </tr>
                    ))}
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

export default CompanyReportsClients
