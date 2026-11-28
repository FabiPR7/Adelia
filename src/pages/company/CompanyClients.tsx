import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import ClientReservationDatePicker from '../../components/ClientReservationDatePicker'
import {
  getCompanyClientsPage,
  isNewCompanyClient,
  type CompanyClientsPage,
} from '../../services/companyClients'
import { getFirestoreErrorMessage, getReservationsByCompany, getTablesByCompany, tablesToMeta } from '../../services/firestore'
import { COMPANY_CLIENT_RESERVATION_LIMIT } from '../../services/firestoreQuery'
import type { CompanyClient, Reservation } from '../../types'
import { dateToIsoDate, dateToTimeInput, formatTimeSpanish } from '../../utils/helpers'
import { reservationStatusView, type ReservationTone } from '../../utils/reservationStatusView'
import styles from './CompanyClients.module.css'

interface CompanyClientsProps {
  companyId: string
}

// Mismo nombre del estado que en Inicio y Reservas (antes tenía su propia copia).
const TONE_CLASS: Record<ReservationTone, string> = {
  ok: styles.statusOk,
  info: styles.statusInfo,
  warn: styles.statusWarn,
  muted: styles.statusMuted,
  danger: styles.statusDanger,
}

/** Las reservas de mesas ya borradas se agrupan en una sola opción del filtro. */
const DELETED_TABLE = '__deleted__'

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean)
  return ((parts[0]?.[0] ?? '?') + (parts[1]?.[0] ?? '')).toUpperCase()
}

function shortDate(date: Date): string {
  return date.toLocaleDateString('es-ES', { day: 'numeric', month: 'short', year: 'numeric' })
}

type ClientSegment = 'all' | 'regular' | 'new'

/** «Habitual»: 3 reservas o más (igual en la lista y en la ficha). */
const REGULAR_MIN_RESERVATIONS = 3
const WEEKDAYS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado']

/** «Hoy», «Ayer», «Hace 5 días»… y la fecha corta a partir de un mes. */
function relativeDay(date: Date, now = Date.now()): string {
  const day = 24 * 60 * 60 * 1000
  const startOf = (value: number) => {
    const d = new Date(value)
    return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()
  }
  const diff = Math.round((startOf(now) - startOf(date.getTime())) / day)
  if (diff === 0) return 'Hoy'
  if (diff === 1) return 'Ayer'
  if (diff === -1) return 'Mañana'
  if (diff < 0) return `En ${Math.abs(diff)} días`
  if (diff < 30) return `Hace ${diff} días`
  return date.toLocaleDateString('es-ES', { day: 'numeric', month: 'short' })
}

/** El valor que más se repite (o null si la lista está vacía). */
function mostFrequent<T>(values: T[]): { value: T; count: number } | null {
  const counts = new Map<T, number>()
  for (const value of values) {
    counts.set(value, (counts.get(value) ?? 0) + 1)
  }
  let best: { value: T; count: number } | null = null
  for (const [value, count] of counts) {
    if (!best || count > best.count) {
      best = { value, count }
    }
  }
  return best
}

function CompanyClients({ companyId }: CompanyClientsProps) {
  const [clients, setClients] = useState<CompanyClient[]>([])
  const [reservations, setReservations] = useState<Reservation[]>([])
  const [tableMeta, setTableMeta] = useState<Record<string, { name: string; capacity: number }>>({})
  const [selectedClientId, setSelectedClientId] = useState<string | null>(null)
  const [searchQuery, setSearchQuery] = useState('')
  const [segment, setSegment] = useState<ClientSegment>('all')
  const [reservationDateFilter, setReservationDateFilter] = useState('')
  const [reservationTimeFilter, setReservationTimeFilter] = useState('')
  const [reservationTableFilter, setReservationTableFilter] = useState('')
  const [isLoading, setIsLoading] = useState(true)
  const [isRefreshing, setIsRefreshing] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [clientsCursor, setClientsCursor] = useState<CompanyClientsPage['cursor']>(null)
  const [loadingMore, setLoadingMore] = useState(false)
  // Historial del cliente elegido: cargando / error (antes un fallo decía «aún no tiene reservas»).
  const [historyState, setHistoryState] = useState<'loading' | 'ready' | 'error'>('ready')
  const [historyReloadKey, setHistoryReloadKey] = useState(0)
  const detailRef = useRef<HTMLElement | null>(null)

  const loadData = useCallback(async (refresh = false) => {
    if (refresh) {
      setIsRefreshing(true)
    } else {
      setIsLoading(true)
    }

    setError(null)

    try {
      const [clientPage, tableRows] = await Promise.all([
        getCompanyClientsPage(companyId),
        getTablesByCompany(companyId),
      ])
      const clientRows = clientPage.clients

      setClients(clientRows)
      setClientsCursor(clientPage.cursor)
      setTableMeta(tablesToMeta(tableRows))

      setSelectedClientId((current) => {
        if (current && clientRows.some((client) => client.id === current)) {
          return current
        }

        return clientRows[0]?.id ?? null
      })
    } catch (err) {
      setError(getFirestoreErrorMessage(err))
    } finally {
      if (refresh) {
        setIsRefreshing(false)
      } else {
        setIsLoading(false)
      }
    }
  }, [companyId])

  useEffect(() => {
    void loadData()
  }, [loadData])

  const loadMoreClients = async () => {
    if (!clientsCursor || loadingMore) {
      return
    }
    setLoadingMore(true)
    try {
      const next = await getCompanyClientsPage(companyId, clientsCursor)
      setClients((current) => [...current, ...next.clients.filter((client) => !current.some((item) => item.id === client.id))])
      setClientsCursor(next.cursor)
    } catch (err) {
      setError(getFirestoreErrorMessage(err))
    } finally {
      setLoadingMore(false)
    }
  }

  useEffect(() => {
    setReservationDateFilter('')
    setReservationTimeFilter('')
    setReservationTableFilter('')
  }, [selectedClientId])

  const segmentCounts = useMemo(() => ({
    all: clients.length,
    regular: clients.filter((client) => client.reservationCount >= REGULAR_MIN_RESERVATIONS).length,
    new: clients.filter((client) => isNewCompanyClient(client)).length,
  }), [clients])

  const filteredClients = useMemo(() => {
    const query = searchQuery.trim().toLowerCase()

    return clients.filter((client) => {
      if (segment === 'regular' && client.reservationCount < REGULAR_MIN_RESERVATIONS) {
        return false
      }
      if (segment === 'new' && !isNewCompanyClient(client)) {
        return false
      }
      if (!query) {
        return true
      }
      return (
        client.name.toLowerCase().includes(query)
        || client.email.toLowerCase().includes(query)
        || client.phone.toLowerCase().includes(query)
      )
    })
  }, [clients, searchQuery, segment])

  const selectedClient = useMemo(
    () => clients.find((client) => client.id === selectedClientId) ?? null,
    [clients, selectedClientId],
  )

  useEffect(() => {
    // Se vacía al cambiar de cliente: antes se veía un momento el historial del anterior
    // con el nombre del nuevo.
    setReservations([])
    if (!selectedClient?.email) {
      setHistoryState('ready')
      return
    }
    let cancelled = false
    setHistoryState('loading')
    void getReservationsByCompany(companyId, {
      clientEmail: selectedClient.email,
      limitCount: COMPANY_CLIENT_RESERVATION_LIMIT,
      // Si tiene más de las que caben, que sean las últimas (última visita, próxima reserva).
      newestFirst: true,
    }).then((rows) => {
      if (!cancelled) {
        setReservations(rows)
        setHistoryState('ready')
      }
    }).catch(() => {
      if (!cancelled) {
        setHistoryState('error')
      }
    })
    return () => {
      cancelled = true
    }
  }, [companyId, selectedClient?.email, historyReloadKey])

  // En el móvil la ficha está debajo de la lista: al elegir un cliente se baja a ella.
  const selectClient = (clientId: string) => {
    setSelectedClientId(clientId)
    if (window.matchMedia('(max-width: 900px)').matches) {
      const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches
      window.requestAnimationFrame(() => {
        detailRef.current?.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' })
      })
    }
  }

  const clientReservations = useMemo(() => {
    return [...reservations].sort((left, right) => right.startTime.getTime() - left.startTime.getTime())
  }, [reservations])

  // Su primera reserva de verdad (el contador guardado no tiene las de antes de que existiera).
  const clientSince = useMemo(() => {
    const times = reservations
      .map((reservation) => Math.min(reservation.startTime.getTime(), reservation.createdAt?.getTime() ?? Infinity))
      .filter((ms) => ms > 0 && Number.isFinite(ms))
    return times.length ? new Date(Math.min(...times)) : null
  }, [reservations])

  const reservationDateOptions = useMemo(() => {
    const dates = new Set(clientReservations.map((reservation) => dateToIsoDate(reservation.startTime)))
    return [...dates].sort((a, b) => b.localeCompare(a))
  }, [clientReservations])

  const reservationTimeOptions = useMemo(() => {
    const times = new Set(
      clientReservations
        .filter((reservation) => !reservationDateFilter || dateToIsoDate(reservation.startTime) === reservationDateFilter)
        .map((reservation) => dateToTimeInput(reservation.startTime)),
    )
    return [...times].sort()
  }, [clientReservations, reservationDateFilter])

  const reservationTableOptions = useMemo(() => {
    const tableIds = new Set(
      clientReservations
        .filter((reservation) => {
          if (reservationDateFilter && dateToIsoDate(reservation.startTime) !== reservationDateFilter) {
            return false
          }

          if (reservationTimeFilter && dateToTimeInput(reservation.startTime) !== reservationTimeFilter) {
            return false
          }

          return true
        })
        .map((reservation) => reservation.tableId)
        // Las reservas sin mesa asignada no son una opción del filtro; las de mesas
        // borradas van juntas (antes salía «Mesa eliminada» una vez por cada una).
        .filter(Boolean)
        .map((tableId) => (tableMeta[tableId] ? tableId : DELETED_TABLE)),
    )

    return [...tableIds]
      .map((tableId) => ({
        id: tableId,
        name: tableId === DELETED_TABLE ? 'Mesa eliminada' : tableMeta[tableId].name,
      }))
      .sort((a, b) => a.name.localeCompare(b.name, 'es'))
  }, [clientReservations, reservationDateFilter, reservationTimeFilter, tableMeta])

  const tableLabel = (tableId: string) => (tableId ? tableMeta[tableId]?.name ?? 'Mesa eliminada' : '—')

  const filteredClientReservations = useMemo(() => {
    return clientReservations.filter((reservation) => {
      if (reservationDateFilter && dateToIsoDate(reservation.startTime) !== reservationDateFilter) {
        return false
      }

      if (reservationTimeFilter && dateToTimeInput(reservation.startTime) !== reservationTimeFilter) {
        return false
      }

      if (reservationTableFilter) {
        const key = tableMeta[reservation.tableId] ? reservation.tableId : DELETED_TABLE
        if (!reservation.tableId || key !== reservationTableFilter) return false
      }

      return true
    })
  }, [clientReservations, reservationDateFilter, reservationTimeFilter, reservationTableFilter, tableMeta])

  const hasReservationFilters = Boolean(
    reservationDateFilter || reservationTimeFilter || reservationTableFilter,
  )

  const clearReservationFilters = () => {
    setReservationDateFilter('')
    setReservationTimeFilter('')
    setReservationTableFilter('')
  }

  const now = Date.now()
  const stats = (() => {
    const visits = clientReservations.filter((row) => row.status === 'confirmed')
    const upcoming = clientReservations
      .filter((row) => row.status !== 'cancelled' && row.startTime.getTime() > now)
      .sort((a, b) => a.startTime.getTime() - b.startTime.getTime())
    return {
      total: clientReservations.length,
      visits: visits.length,
      cancelled: clientReservations.filter((row) => row.status === 'cancelled' && !row.noShow).length,
      noShows: clientReservations.filter((row) => row.noShow === true).length,
      lastVisit: visits[0]?.startTime ?? null,
      next: upcoming[0]?.startTime ?? null,
    }
  })()

  // Hábitos del cliente, sacados de sus reservas no canceladas.
  const habits = (() => {
    const kept = clientReservations.filter((row) => row.status !== 'cancelled')
    if (kept.length === 0) {
      return null
    }
    const table = mostFrequent(kept.map((row) => row.tableId).filter(Boolean))
    const hour = mostFrequent(kept.map((row) => formatTimeSpanish(row.startTime)))
    const weekday = mostFrequent(kept.map((row) => row.startTime.getDay()))
    const averagePax = kept.reduce((sum, row) => sum + (row.pax || 0), 0) / kept.length
    return {
      table: table ? { name: tableLabel(table.value), count: table.count } : null,
      hour,
      weekday: weekday ? { name: WEEKDAYS[weekday.value], count: weekday.count } : null,
      averagePax,
      total: kept.length,
    }
  })()

  if (isLoading) {
    return (
      <div className={styles.wrapper}>
        <div className={styles.loadingState}>Cargando clientes…</div>
      </div>
    )
  }

  return (
    <div className={styles.wrapper}>
      <header className={styles.header}>
        <div>
          <h2 className={styles.title}>Clientes</h2>
          <p className={styles.subtitle}>
            {clients.length}{clientsCursor ? '+' : ''} {clients.length === 1 && !clientsCursor ? 'cliente' : 'clientes'}
            {clientsCursor ? ' (hay más)' : ''} · quien ha reservado en tu local
          </p>
        </div>
        <div className={styles.searchRow}>
          <label className={styles.search}>
            <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
              <circle cx="11" cy="11" r="7" />
              <path d="m20 20-3.5-3.5" />
            </svg>
            <input
              type="search"
              className={styles.searchInput}
              placeholder="Buscar nombre, correo o teléfono"
              aria-label="Buscar cliente"
              value={searchQuery}
              onChange={(event) => setSearchQuery(event.target.value)}
            />
          </label>
          <button
            type="button"
            className={styles.refreshButton}
            onClick={() => void loadData(true)}
            disabled={isRefreshing}
          >
            {isRefreshing ? 'Actualizando…' : 'Actualizar'}
          </button>
        </div>
      </header>

      {error && <div className={styles.errorState} role="alert">{error}</div>}

      <div className={styles.layout}>
        <section className={styles.listPanel} aria-label="Lista de clientes">
          <div className={styles.segmented} role="group" aria-label="Filtrar clientes">
            {([
              ['all', 'Todos'],
              ['regular', 'Habituales'],
              ['new', 'Nuevos'],
            ] as [ClientSegment, string][]).map(([id, label]) => (
              <button
                key={id}
                type="button"
                className={`${styles.segmentedButton} ${segment === id ? styles.segmentedButtonOn : ''}`}
                aria-pressed={segment === id}
                onClick={() => setSegment(id)}
                title={
                  id === 'regular'
                    ? `${REGULAR_MIN_RESERVATIONS} reservas o más`
                    : id === 'new'
                      ? 'Primera reserva en los últimos 30 días'
                      : undefined
                }
              >
                {label}
                <span className={styles.segmentedCount}>{segmentCounts[id]}</span>
              </button>
            ))}
          </div>
          {filteredClients.length === 0 ? (
            <div className={styles.emptyState}>
              {clients.length === 0
                ? 'Aún no hay clientes. Aparecerán cuando reserven con su correo.'
                : searchQuery.trim()
                  ? clientsCursor
                    ? `Ninguno de los ${clients.length} clientes cargados coincide. Pulsa «Cargar más clientes» para buscar entre los demás.`
                    : 'Ningún cliente coincide con la búsqueda.'
                  : segment === 'regular'
                    ? `Aún no hay clientes con ${REGULAR_MIN_RESERVATIONS} reservas o más.`
                    : 'No hay clientes nuevos en los últimos 30 días.'}
            </div>
          ) : (
            <ul className={styles.clientList}>
              {filteredClients.map((client) => (
                <li key={client.id}>
                  <button
                    type="button"
                    className={`${styles.clientItem} ${selectedClientId === client.id ? styles.clientItemActive : ''}`}
                    aria-pressed={selectedClientId === client.id}
                    onClick={() => selectClient(client.id)}
                  >
                    <span className={styles.avatar} aria-hidden="true">{initials(client.name)}</span>
                    <span className={styles.clientText}>
                      <span className={styles.clientNameRow}>
                        <span className={styles.clientName} title={client.name}>{client.name}</span>
                        {isNewCompanyClient(client) ? <span className={styles.badgeNew}>Nuevo</span> : null}
                      </span>
                      <span className={styles.clientMeta} title={client.email}>{client.email}</span>
                    </span>
                    <span className={styles.clientSide}>
                      <span className={styles.clientCount} aria-label={`${client.reservationCount} reservas`}>
                        {client.reservationCount}
                      </span>
                      <span className={styles.clientLast} title={`Última reserva: ${shortDate(client.lastReservationDate)}`}>
                        {relativeDay(client.lastReservationDate)}
                      </span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          {clientsCursor ? (
            <button
              type="button"
              className={styles.loadMoreButton}
              onClick={() => void loadMoreClients()}
              disabled={loadingMore}
            >
              {loadingMore ? 'Cargando…' : 'Cargar más clientes'}
            </button>
          ) : null}
          <footer className={styles.listFooter}>
            <span>
              <strong>{filteredClients.length}</strong> de {clients.length}
              {clientsCursor ? '+' : ''}
            </span>
            <span>
              {/* «Nuevo» es primera reserva en los últimos 30 días, no «este mes». */}
              <strong>{segmentCounts.new}</strong> {segmentCounts.new === 1 ? 'nuevo' : 'nuevos'} (30 días) ·{' '}
              <strong>{segmentCounts.regular}</strong> {segmentCounts.regular === 1 ? 'habitual' : 'habituales'}
            </span>
          </footer>
        </section>

        <section className={styles.detailPanel} aria-label="Ficha del cliente" ref={detailRef}>
          {!selectedClient ? (
            <div className={styles.detailEmpty}>Selecciona un cliente de la lista.</div>
          ) : (
            <>
              <div className={styles.profile}>
                <span className={styles.profileAvatar} aria-hidden="true">{initials(selectedClient.name)}</span>
                <div className={styles.profileMain}>
                  <div className={styles.profileNameRow}>
                    <h3 className={styles.profileName}>{selectedClient.name}</h3>
                    {/* La misma regla que el filtro «Habituales» de la lista. */}
                    {isNewCompanyClient(selectedClient) ? (
                      <span className={styles.badgeNew}>Nuevo</span>
                    ) : selectedClient.reservationCount >= REGULAR_MIN_RESERVATIONS ? (
                      <span className={styles.badgeRegular}>Habitual</span>
                    ) : null}
                  </div>
                  <div className={styles.contact}>
                    {selectedClient.email ? <a href={`mailto:${selectedClient.email}`}>{selectedClient.email}</a> : null}
                    {selectedClient.phone ? (
                      <a href={`tel:${selectedClient.phone.replace(/\s+/g, '')}`}>{selectedClient.phone}</a>
                    ) : (
                      <span>Sin teléfono</span>
                    )}
                    <span>Cliente desde {shortDate(clientSince ?? selectedClient.firstReservationDate)}</span>
                  </div>
                </div>
                <div className={styles.profileActions}>
                  {selectedClient.email ? (
                    <a className={styles.actionButton} href={`mailto:${selectedClient.email}`}>
                      <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                        <rect x="3" y="5" width="18" height="14" rx="2" />
                        <path d="m3 7 9 6 9-6" />
                      </svg>
                      Correo
                    </a>
                  ) : null}
                  {selectedClient.phone ? (
                    <a className={styles.actionButton} href={`tel:${selectedClient.phone.replace(/\s+/g, '')}`}>
                      <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                        <path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1.9.4 1.8.7 2.7a2 2 0 0 1-.5 2.1L8 9.8a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.7.7a2 2 0 0 1 1.7 2z" />
                      </svg>
                      Llamar
                    </a>
                  ) : null}
                </div>
              </div>

              <dl className={styles.stats}>
                <div className={styles.stat}>
                  <dt>Reservas</dt>
                  <dd>{stats.total}</dd>
                </div>
                <div className={styles.stat}>
                  <dt>Asistió</dt>
                  <dd>{stats.visits}</dd>
                </div>
                <div className={styles.stat}>
                  <dt>Canceladas</dt>
                  <dd>{stats.cancelled}</dd>
                </div>
                <div className={styles.stat}>
                  <dt>Faltas</dt>
                  <dd className={stats.noShows > 0 ? styles.statDanger : ''}>{stats.noShows}</dd>
                </div>
                <div className={styles.stat}>
                  <dt>Última visita</dt>
                  <dd className={styles.statDate}>{stats.lastVisit ? shortDate(stats.lastVisit) : '—'}</dd>
                </div>
                <div className={styles.stat}>
                  <dt>Próxima reserva</dt>
                  <dd className={styles.statDate}>{stats.next ? shortDate(stats.next) : '—'}</dd>
                </div>
              </dl>

              {habits ? (
                <div className={styles.habits}>
                  <h4 className={styles.habitsTitle}>Hábitos</h4>
                  <div className={styles.habitList}>
                    <div className={styles.habit}>
                      <span className={styles.habitLabel}>Mesa favorita</span>
                      <span className={styles.habitValue}>{habits.table?.name ?? '—'}</span>
                      {habits.table ? (
                        <span className={styles.habitHint}>
                          {habits.table.count} de {habits.total} {habits.total === 1 ? 'vez' : 'veces'}
                        </span>
                      ) : null}
                    </div>
                    <div className={styles.habit}>
                      <span className={styles.habitLabel}>Hora habitual</span>
                      <span className={styles.habitValue}>{habits.hour?.value ?? '—'}</span>
                      {habits.hour ? (
                        <span className={styles.habitHint}>
                          {habits.hour.count} de {habits.total} {habits.total === 1 ? 'vez' : 'veces'}
                        </span>
                      ) : null}
                    </div>
                    <div className={styles.habit}>
                      <span className={styles.habitLabel}>Día preferido</span>
                      <span className={`${styles.habitValue} ${styles.capitalize}`}>{habits.weekday?.name ?? '—'}</span>
                      {habits.weekday ? (
                        <span className={styles.habitHint}>
                          {habits.weekday.count} de {habits.total} {habits.total === 1 ? 'vez' : 'veces'}
                        </span>
                      ) : null}
                    </div>
                    <div className={styles.habit}>
                      <span className={styles.habitLabel}>Viene con</span>
                      <span className={styles.habitValue}>
                        {habits.averagePax.toLocaleString('es-ES', { maximumFractionDigits: 1 })}{' '}
                        {Math.round(habits.averagePax) === 1 ? 'persona' : 'personas'}
                      </span>
                      <span className={styles.habitHint}>de media por reserva</span>
                    </div>
                  </div>
                </div>
              ) : null}

              <div className={styles.historyHead}>
                <h4 className={styles.historyTitle}>
                  Historial
                  <span className={styles.historyCount}>
                    {hasReservationFilters
                      ? `${filteredClientReservations.length} de ${clientReservations.length}`
                      : clientReservations.length}
                  </span>
                </h4>
                {/* Con muchas reservas solo se cargan las últimas: las cifras de arriba son de esas. */}
                {clientReservations.length >= COMPANY_CLIENT_RESERVATION_LIMIT ? (
                  <p className={styles.historyNote}>
                    Se muestran sus {COMPANY_CLIENT_RESERVATION_LIMIT} reservas más recientes (de {selectedClient.reservationCount}).
                  </p>
                ) : null}
                {clientReservations.length > 0 && (
                  <div className={styles.reservationFilters}>
                    <ClientReservationDatePicker
                      value={reservationDateFilter}
                      onChange={(isoDate) => {
                        setReservationDateFilter(isoDate)
                        setReservationTimeFilter('')
                        setReservationTableFilter('')
                      }}
                      reservations={clientReservations}
                      availableDates={reservationDateOptions}
                    />
                    <label className={styles.filterField}>
                      <span>Hora</span>
                      <select
                        value={reservationTimeFilter}
                        onChange={(event) => {
                          setReservationTimeFilter(event.target.value)
                          setReservationTableFilter('')
                        }}
                      >
                        <option value="">Todas</option>
                        {reservationTimeOptions.map((time) => (
                          <option key={time} value={time}>{time}</option>
                        ))}
                      </select>
                    </label>
                    <label className={styles.filterField}>
                      <span>Mesa</span>
                      <select
                        value={reservationTableFilter}
                        onChange={(event) => setReservationTableFilter(event.target.value)}
                      >
                        <option value="">Todas</option>
                        {reservationTableOptions.map((table) => (
                          <option key={table.id} value={table.id}>{table.name}</option>
                        ))}
                      </select>
                    </label>
                    {hasReservationFilters && (
                      <button type="button" className={styles.filterClearButton} onClick={clearReservationFilters}>
                        Limpiar
                      </button>
                    )}
                  </div>
                )}
              </div>

              {historyState === 'loading' ? (
                <div className={styles.detailEmpty} aria-busy="true">Cargando su historial…</div>
              ) : historyState === 'error' ? (
                <div className={styles.historyError} role="alert">
                  <span>No se pudo cargar su historial.</span>
                  <button type="button" className={styles.filterClearButton} onClick={() => setHistoryReloadKey((key) => key + 1)}>
                    Reintentar
                  </button>
                </div>
              ) : clientReservations.length === 0 ? (
                <div className={styles.detailEmpty}>Este cliente aún no tiene reservas con su correo.</div>
              ) : filteredClientReservations.length === 0 ? (
                <div className={styles.detailEmpty}>Ninguna reserva coincide con los filtros.</div>
              ) : (
                <div className={styles.tableWrap}>
                  <table className={styles.table}>
                    <thead>
                      <tr>
                        <th scope="col">Fecha</th>
                        <th scope="col">Hora</th>
                        <th scope="col">Mesa</th>
                        <th scope="col">Pers.</th>
                        <th scope="col">Estado</th>
                        <th scope="col">Notas</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredClientReservations.map((reservation) => {
                        const status = reservationStatusView(reservation, now)
                        return (
                          <tr key={reservation.id}>
                            <td className={styles.nowrap}>{shortDate(reservation.startTime)}</td>
                            <td className={styles.nowrap}>{formatTimeSpanish(reservation.startTime)}</td>
                            <td className={styles.nowrap}>{tableLabel(reservation.tableId)}</td>
                            <td>{reservation.pax}</td>
                            <td><span className={`${styles.status} ${TONE_CLASS[status.tone]}`}>{status.label}</span></td>
                            <td className={styles.notes}>{reservation.notes || '—'}</td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </>
          )}
        </section>
      </div>

      <footer className={styles.legalFooter}>
        Uso permitido para gestionar reservas del local. Informa a tus clientes en tu política de
        privacidad.{' '}
        <a href="/legal/aviso-legal" target="_blank" rel="noreferrer">Aviso legal</a>
        {' · '}
        <a href="/legal/privacidad" target="_blank" rel="noreferrer">Privacidad</a>
        {' · '}
        <a href="/legal/terminos" target="_blank" rel="noreferrer">Términos</a>
        {' · '}
        <a href="/legal/cookies" target="_blank" rel="noreferrer">Cookies</a>
      </footer>
    </div>
  )
}

export default CompanyClients
