import { useEffect, useMemo, useState } from 'react'
import { LuneliaImpactCard } from '../../components/company/LuneliaImpactCard'
import { TodayOfferCard } from '../../components/company/TodayOfferCard'
import { useCompanyDemo } from '../../context/CompanyDemoContext'
import { useAuth } from '../../context/AuthContext'
import { useCompanyNotifications } from '../../hooks/useCompanyNotifications'
import { useNewReservationNotice } from '../../hooks/useNewReservationNotice'
import { getReservationsByCompany, getTablesByCompany } from '../../services/firestore'
import { COMPANY_REVIEW_PAGE_SIZE } from '../../services/firestoreQuery'
import { getCompanyPromotions } from '../../services/promotions'
import { getCompanyReviews } from '../../services/companyReviews'
import type { CompanyTab, Reservation, RestaurantTable } from '../../types'
import type { CompanyPromotion } from '../../types/company'
import type { CompanyReview } from '../../types/review'
import { cleanReviewExcerpt } from '../../utils/reviewCommentTags'
import { reservationStatusView } from '../../utils/reservationStatusView'
import type { CSSProperties } from 'react'
import { BookOpen, CalendarCheck, CalendarDays, CalendarPlus, CalendarX, ChevronRight, Clock, MessageSquareText, Star, Tag, Ticket, Users, type LucideIcon } from 'lucide-react'
import { useResolvedPanelTheme } from '../../hooks/usePanelTheme'
import { zoneForTab, zoneStyle } from '../../utils/panelZones'
import { activityDayLabel, parseActivity, type ActivityEntry, type ActivityKind } from '../../utils/companyActivity'
import styles from './CompanyHome.module.css'
import { formatNumber } from '../../utils/formatNumber'

interface CompanyHomeProps {
  companyId: string
  onOpenTab: (tab: CompanyTab) => void
  /** Abre Reservas en ese día (para marcar la asistencia que quedó pendiente). */
  onOpenReservationsDay?: (date: Date) => void
  /** Abre Reservas con el formulario de reserva nueva (no se pasa si no se puede). */
  onNewReservation?: () => void
}

interface QuickAction {
  key: string
  tab: CompanyTab
  label: string
  hint: string
  Icon: LucideIcon
  onClick: () => void
}

/** «¿Qué quieres hacer?»: botones grandes, uno por tarea, con el color de su zona. */
function QuickActions({ actions }: { actions: QuickAction[] }) {
  const theme = useResolvedPanelTheme()
  return (
    <section className={styles.quick} aria-labelledby="quick-title">
      <h2 id="quick-title" className={styles.quickTitle}>¿Qué quieres hacer?</h2>
      <div className={styles.quickGrid}>
        {actions.map(({ key, tab, label, hint, Icon, onClick }) => (
          <button
            key={key}
            type="button"
            className={styles.quickButton}
            style={zoneStyle(zoneForTab(tab), theme) as CSSProperties}
            onClick={onClick}
          >
            <span className={styles.quickIcon} aria-hidden="true">
              <Icon size={24} strokeWidth={2} />
            </span>
            <span className={styles.quickText}>
              <strong>{label}</strong>
              <span>{hint}</span>
            </span>
            <ChevronRight size={18} className={styles.quickChevron} aria-hidden="true" />
          </button>
        ))}
      </div>
    </section>
  )
}

function startOfDay(date: Date): Date {
  const next = new Date(date)
  next.setHours(0, 0, 0, 0)
  return next
}

/** Días de calendario (no 24 h): así el cambio de hora no descuadra la semana. */
function addDays(date: Date, days: number): Date {
  const next = new Date(date)
  next.setDate(next.getDate() + days)
  return next
}

/** Al volver a la pestaña tras un rato, se recarga por si algo cambió. */
const STALE_AFTER_MS = 10 * 60_000

/** Avisos que salen en «Actividad reciente» (los de juego, liga… no). */
const ACTIVITY_TYPES = new Set(['reservation_new', 'reservation_cancelled_by_client', 'review_received'])

function sameDay(a: Date, b: Date): boolean {
  return a.toDateString() === b.toDateString()
}

/** Estrellas de 0 a 5 (una nota rara no rompe la pantalla). */
function starCount(rating: number): number {
  return Math.min(5, Math.max(0, Math.round(Number(rating) || 0)))
}

function timeLabel(date: Date): string {
  return date.toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' })
}

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean)
  return ((parts[0]?.[0] ?? '?') + (parts[1]?.[0] ?? '')).toUpperCase()
}

const ACTIVITY_LOOK: Record<ActivityKind, { label: string; tone: string; Icon: typeof CalendarCheck }> = {
  reservation_new: { label: 'Nueva reserva', tone: 'ok', Icon: CalendarCheck },
  reservation_cancelled_by_client: { label: 'Canceló', tone: 'bad', Icon: CalendarX },
  review_received: { label: 'Nueva reseña', tone: 'star', Icon: Star },
}

/** Una ficha de «Actividad reciente»: quién, qué pasó y para cuándo. */
function ActivityRow({ item, onOpen }: { item: ActivityEntry; onOpen: () => void }) {
  const look = ACTIVITY_LOOK[item.kind] ?? ACTIVITY_LOOK.reservation_new
  const toneClass = look.tone === 'ok' ? styles.toneOk : look.tone === 'bad' ? styles.toneBad : styles.toneStar
  return (
    <button type="button" className={styles.activityRow} onClick={onOpen}>
      <span className={`${styles.activityAvatar} ${toneClass}`} aria-hidden="true">
        {item.name ? initials(item.name) : <look.Icon size={16} />}
        <span className={styles.activityBadge}>
          <look.Icon size={11} />
        </span>
      </span>
      <span className={styles.activityBody}>
        <span className={styles.activityTop}>
          <span className={styles.activityName}>{item.name ?? look.label}</span>
          <span className={styles.activityTime}>{timeLabel(item.at)}</span>
        </span>
        {item.name ? (
          <span className={styles.activityMeta}>
            <span className={`${styles.activityKind} ${toneClass}`}>{look.label}</span>
            {item.forDate ? (
              <span className={styles.activityChip}>
                <Clock size={12} aria-hidden="true" />
                {item.forDate}{item.forTime ? ` · ${item.forTime}` : ''}
              </span>
            ) : null}
            {item.people ? (
              <span className={styles.activityChip}>
                <Users size={12} aria-hidden="true" />
                {item.people} {item.people === 1 ? 'persona' : 'personas'}
              </span>
            ) : null}
            {item.rating != null ? (
              <span className={styles.activityStars} aria-label={`${item.rating} de 5`}>
                {'★'.repeat(item.rating)}<span className={styles.starsOff}>{'★'.repeat(Math.max(0, 5 - item.rating))}</span>
              </span>
            ) : null}
          </span>
        ) : (
          <span className={styles.activityText}>{item.text}</span>
        )}
      </span>
      <ChevronRight size={16} className={styles.activityChevron} aria-hidden="true" />
    </button>
  )
}

function greeting(now: Date): string {
  const hour = now.getHours()
  if (hour < 14) return 'Buenos días'
  if (hour < 21) return 'Buenas tardes'
  return 'Buenas noches'
}

function delta(
  current: number,
  previous: number,
  [one, many]: [string, string],
): { text: string; tone: 'up' | 'down' | 'flat' } {
  const diff = current - previous
  const unit = Math.abs(diff) === 1 ? one : many
  if (diff === 0) return { text: `Igual que el mismo día de la semana pasada`, tone: 'flat' }
  const sign = diff > 0 ? '+' : '−'
  return {
    text: `${sign}${Math.abs(diff)} ${unit} frente a la semana pasada`,
    tone: diff > 0 ? 'up' : 'down',
  }
}


/** Portada del panel: el servicio de hoy, cómo va la semana y lo que necesita atención. */
function CompanyHome({ companyId, onOpenTab, onOpenReservationsDay, onNewReservation }: CompanyHomeProps) {
  const { company } = useAuth()
  const { notifications } = useCompanyNotifications()
  const demo = useCompanyDemo()
  const [reservations, setReservations] = useState<Reservation[]>([])
  // null = no se pudo cargar (no es lo mismo que «no tienes ninguna»).
  const [tables, setTables] = useState<RestaurantTable[] | null>([])
  const [promotions, setPromotions] = useState<CompanyPromotion[] | null>([])
  const [reviews, setReviews] = useState<CompanyReview[] | null>([])
  const [loadedFor, setLoadedFor] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  // La hora avanza sola (si se deja abierto todo el servicio, «Por marcar» y el día cambian).
  const [now, setNow] = useState(() => new Date())
  const [reloadKey, setReloadKey] = useState(0)

  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 60_000)
    return () => window.clearInterval(timer)
  }, [])

  // Reserva nueva o cancelada por un cliente (llega por los avisos en directo): se recarga.
  useNewReservationNotice(() => setReloadKey((key) => key + 1))

  // Volver a la pestaña tras un rato: se recarga.
  useEffect(() => {
    const loadedAt = Date.now()
    const onVisible = () => {
      if (document.visibilityState === 'visible' && Date.now() - loadedAt > STALE_AFTER_MS) {
        setReloadKey((key) => key + 1)
      }
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => document.removeEventListener('visibilitychange', onVisible)
  }, [reloadKey])

  // Pasada la medianoche, se cargan los días nuevos.
  const dayKey = now.toDateString()

  useEffect(() => {
    let cancelled = false
    const today = startOfDay(new Date())
    // Lo justo: el mismo día de la semana pasada (−7) y hasta el domingo (+6).
    // Antes se leían 21 días.
    const from = addDays(today, -7)
    const to = addDays(today, 7)
    void Promise.all([
      getReservationsByCompany(companyId, { from, to, skipCache: reloadKey > 0 }),
      getTablesByCompany(companyId).catch(() => null),
      getCompanyPromotions(companyId).catch(() => null),
      getCompanyReviews(companyId).catch(() => null),
    ])
      .then(([reservationRows, tableRows, promotionRows, reviewRows]) => {
        if (cancelled) return
        setReservations(reservationRows)
        setTables(tableRows)
        setPromotions(promotionRows)
        setReviews(reviewRows)
        setError(null)
        setLoadedFor(companyId)
      })
      .catch(() => {
        if (!cancelled) setError('No se pudieron cargar las reservas.')
      })
    return () => {
      cancelled = true
    }
  }, [companyId, reloadKey, dayKey])

  // Esqueleto solo la primera vez (o al cambiar de local); al recargar se cambia sin parpadeo.
  const loading = loadedFor !== companyId && !error

  const data = useMemo(() => {
    const today = startOfDay(now)
    const lastWeekSameDay = addDays(today, -7)
    const active = (row: Reservation) => row.status !== 'cancelled'

    const todayRows = reservations
      .filter((row) => sameDay(row.startTime, today))
      .sort((a, b) => a.startTime.getTime() - b.startTime.getTime())
    const todayActive = todayRows.filter(active)
    const lastWeekRows = reservations.filter((row) => sameDay(row.startTime, lastWeekSameDay) && active(row))

    const guestsToday = todayActive.reduce((sum, row) => sum + (row.pax || 0), 0)
    const guestsLastWeek = lastWeekRows.reduce((sum, row) => sum + (row.pax || 0), 0)
    // Solo mesas que siguen existiendo (una borrada salía como «5 / 4»).
    const tableIds = new Set((tables ?? []).map((table) => table.id))
    const tablesUsedToday = new Set(todayActive.map((row) => row.tableId).filter((id) => tableIds.has(id))).size

    const weekAgo = addDays(today, -6)
    // Faltas sobre las reservas que ya han pasado (no sobre las de esta noche ni las canceladas).
    const pastWeek = reservations.filter((row) => (
      row.startTime >= weekAgo
      && row.startTime.getTime() <= now.getTime()
      && (row.status !== 'cancelled' || row.noShow === true)
    ))
    const noShows = pastWeek.filter((row) => row.noShow === true).length

    // Por marcar: también las de días anteriores que se quedaron sin marcar (última semana).
    const pendingAttendance = reservations.filter(
      (row) => row.status === 'completed' && row.startTime >= weekAgo && row.startTime.getTime() <= now.getTime(),
    )
    const pendingToday = pendingAttendance.filter((row) => sameDay(row.startTime, today)).length

    // Semana de lunes a domingo (la actual).
    const monday = addDays(today, -((today.getDay() + 6) % 7))
    const week = ['L', 'M', 'X', 'J', 'V', 'S', 'D'].map((label, index) => {
      const day = addDays(monday, index)
      return {
        label,
        isToday: sameDay(day, today),
        count: reservations.filter((row) => sameDay(row.startTime, day) && active(row)).length,
      }
    })
    const weekMax = Math.max(1, ...week.map((day) => day.count))
    const weekTotal = week.reduce((sum, day) => sum + day.count, 0)

    const activePromotions = (promotions ?? [])
      .filter((promo) => promo.active)
      .map((promo) => ({
        id: promo.id,
        title: promo.title,
        used: promo.currentRedemptions ?? 0,
        max: promo.maxRedemptions,
      }))

    const reviewRows = reviews ?? []
    const unanswered = reviewRows.filter((review) => !review.ownerReply)
    // Solo se cargan las últimas: si se llega al tope, se dice que son «de las últimas».
    const unansweredOfRecent = reviewRows.length >= COMPANY_REVIEW_PAGE_SIZE
    // Media y total del local (contadores guardados): las reseñas cargadas son solo las últimas.
    const storedCount = company?.reviewCount ?? 0
    const reviewCount = storedCount > 0 ? storedCount : reviewRows.length
    const average = storedCount > 0 && company?.reviewRatingSum
      ? company.reviewRatingSum / storedCount
      : reviewRows.length
        ? reviewRows.reduce((sum, review) => sum + review.rating, 0) / reviewRows.length
        : null

    const attention: Array<{ id: string; title: string; body: string; tone: 'danger' | 'warn' | 'info'; tab: CompanyTab }> = []
    if (pendingAttendance.length > 0) {
      attention.push({
        id: 'attendance',
        title: `${pendingAttendance.length} ${pendingAttendance.length === 1 ? 'asistencia' : 'asistencias'} por marcar`,
        body: 'Marca quién vino para que sus premios y misiones cuenten.',
        tone: 'danger',
        tab: 'reservations',
      })
    }
    if (tables && tables.length === 0) {
      attention.push({
        id: 'tables',
        title: 'Aún no tienes mesas',
        body: 'Tus clientes no pueden reservar hasta que añadas mesas.',
        tone: 'danger',
        tab: 'tables',
      })
    }
    if (unanswered.length > 0) {
      attention.push({
        id: 'reviews',
        title: `${unanswered.length} ${unanswered.length === 1 ? 'reseña sin responder' : 'reseñas sin responder'}${unansweredOfRecent ? ` de las ${COMPANY_REVIEW_PAGE_SIZE} últimas` : ''}`,
        body: 'Responder mejora tu valoración y la confianza de nuevos clientes.',
        tone: 'warn',
        tab: 'clients-reviews',
      })
    }
    for (const promo of activePromotions) {
      if (promo.max && promo.used / promo.max >= 0.8) {
        attention.push({
          id: `promo-${promo.id}`,
          title: `«${promo.title}» casi agotada`,
          body: `${promo.used} de ${promo.max} plazas usadas.`,
          tone: 'info',
          tab: 'clients-promotions',
        })
      }
    }

    // De los avisos del local (ya cargados para la campana: ninguna lectura más).
    // Antes salía de las reservas de estas dos semanas, así que no aparecían las
    // hechas hoy para dentro de un mes, ni las cancelaciones.
    const activity = notifications
      .filter((item) => ACTIVITY_TYPES.has(item.type))
      .map((item) => parseActivity(item.id, item.type as ActivityKind, new Date(item.createdAt), item.body || item.title))
      .filter((item) => !Number.isNaN(item.at.getTime()))
      .sort((a, b) => b.at.getTime() - a.at.getTime())
      .slice(0, 6)

    return {
      todayRows,
      todayActive,
      guestsToday,
      tablesUsedToday,
      noShows,
      pastWeekCount: pastWeek.length,
      pendingAttendance,
      pendingToday,
      reviewCount,
      reservationsDelta: delta(todayActive.length, lastWeekRows.length, ['reserva', 'reservas']),
      guestsDelta: delta(guestsToday, guestsLastWeek, ['comensal', 'comensales']),
      week,
      weekMax,
      weekTotal,
      activePromotions,
      unanswered,
      average,
      latestReviews: [...reviewRows].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime()).slice(0, 2),
      attention,
      activity,
    }
  }, [company?.reviewCount, company?.reviewRatingSum, notifications, now, promotions, reservations, reviews, tables])

  const tableName = useMemo(() => {
    const map = new Map((tables ?? []).map((table) => [table.id, table.name]))
    return (id: string) => map.get(id) ?? '—'
  }, [tables])

  // Al día más antiguo sin marcar: si no, se abría hoy y no se veían las de días anteriores.
  const openPendingAttendance = () => {
    const oldest = data.pendingAttendance.reduce(
      (first, row) => (row.startTime < first ? row.startTime : first),
      now,
    )
    if (onOpenReservationsDay) onOpenReservationsDay(oldest)
    else onOpenTab('reservations')
  }

  const companyName = (company?.name ?? '').trim()
  const dateLabel = now.toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'long' })

  // Primera carga fallida: solo el error y «Reintentar» (no una portada llena de ceros).
  if (error && loadedFor !== companyId) {
    return (
      <div className={styles.page}>
        <div className={styles.error} role="alert">
          <span>{error}</span>
          <button
            type="button"
            className={styles.secondaryButton}
            onClick={() => {
              // Se vuelve al esqueleto mientras se intenta de nuevo (si no, no se notaba nada).
              setError(null)
              setReloadKey((key) => key + 1)
            }}
          >
            Reintentar
          </button>
        </div>
      </div>
    )
  }

  if (loading) {
    return (
      <div className={styles.page} aria-busy="true">
        <div className={styles.skeletonHeader} />
        <div className={styles.kpis}>
          {[0, 1, 2, 3].map((key) => <div key={key} className={styles.skeletonCard} />)}
        </div>
        <div className={styles.skeletonBlock} />
      </div>
    )
  }

  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <div>
          <h1 className={styles.title}>{greeting(now)}{companyName ? `, ${companyName}` : ''}</h1>
          <p className={styles.subtitle}>
            <span className={styles.capitalize}>{dateLabel}</span> · {data.todayActive.length}{' '}
            {data.todayActive.length === 1 ? 'reserva' : 'reservas'} hoy
          </p>
        </div>
      </header>

      <QuickActions
        actions={[
          onNewReservation
            ? { key: 'new', tab: 'reservations', label: 'Apuntar una reserva', hint: 'Por teléfono o en la puerta', Icon: CalendarPlus, onClick: onNewReservation }
            : { key: 'new', tab: 'reservations', label: 'Ver el calendario', hint: 'Todas tus reservas', Icon: CalendarPlus, onClick: () => onOpenTab('reservations') },
          { key: 'today', tab: 'reservations', label: 'Reservas de hoy', hint: `${data.todayActive.length} ${data.todayActive.length === 1 ? 'reserva' : 'reservas'} · ${data.guestsToday} personas`, Icon: CalendarDays, onClick: () => onOpenTab('reservations') },
          { key: 'clients', tab: 'clients-reservations', label: 'Mis clientes', hint: 'Quién viene y cuándo', Icon: Users, onClick: () => onOpenTab('clients-reservations') },
          { key: 'promos', tab: 'clients-promotions', label: 'Promociones', hint: data.activePromotions.length > 0 ? `${data.activePromotions.length} activas` : 'Crea una oferta', Icon: Tag, onClick: () => onOpenTab('clients-promotions') },
          { key: 'menu', tab: 'menu', label: 'Mi carta', hint: 'Platos, precios y QR', Icon: BookOpen, onClick: () => onOpenTab('menu') },
          { key: 'reviews', tab: 'clients-reviews', label: 'Reseñas', hint: 'Lee y responde', Icon: MessageSquareText, onClick: () => onOpenTab('clients-reviews') },
        ]}
      />

      {error ? (
        <div className={styles.error} role="alert">
          <span>{error}</span>
          <button type="button" className={styles.secondaryButton} onClick={() => setReloadKey((key) => key + 1)}>
            Reintentar
          </button>
        </div>
      ) : null}

      {data.pendingAttendance.length > 0 ? (
        <div className={styles.notice} role="status">
          <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
            <circle cx="12" cy="12" r="9" />
            <path d="M12 7v6M12 16.5v.5" />
          </svg>
          <span className={styles.noticeText}>
            <strong>
              {data.pendingAttendance.length}{' '}
              {data.pendingAttendance.length === 1 ? 'reserva está pendiente' : 'reservas están pendientes'}
            </strong>{' '}
            de marcar asistencia
            {data.pendingAttendance.length > data.pendingToday
              ? ` (${data.pendingAttendance.length - data.pendingToday} de días anteriores)`
              : ''}
            .
          </span>
          <button
            type="button"
            className={styles.noticeButton}
            onClick={openPendingAttendance}
          >
            {data.pendingAttendance.length > data.pendingToday ? 'Ir a marcarlas' : 'Marcar asistencia'}
          </button>
        </div>
      ) : null}

      <div className={styles.kpis}>
        <section className={styles.kpi}>
          <span className={styles.kpiLabel}>Reservas hoy</span>
          <span className={styles.kpiValue}>{data.todayActive.length}</span>
          <span className={`${styles.kpiDelta} ${styles[`delta_${data.reservationsDelta.tone}`]}`}>{data.reservationsDelta.text}</span>
        </section>
        <section className={styles.kpi}>
          <span className={styles.kpiLabel}>Comensales hoy</span>
          <span className={styles.kpiValue}>{data.guestsToday}</span>
          <span className={`${styles.kpiDelta} ${styles[`delta_${data.guestsDelta.tone}`]}`}>{data.guestsDelta.text}</span>
        </section>
        <section className={styles.kpi}>
          <span className={styles.kpiLabel}>Mesas reservadas hoy</span>
          <span className={styles.kpiValue}>
            {data.tablesUsedToday}
            <span className={styles.kpiOf}> / {tables ? tables.length : '—'}</span>
          </span>
          <span className={styles.kpiDelta}>
            {!tables
              ? 'No se pudieron cargar tus mesas'
              : tables.length > 0
                ? `${Math.round((data.tablesUsedToday / tables.length) * 100)} % de tus mesas`
                : 'Añade mesas para recibir reservas'}
          </span>
        </section>
        <section className={styles.kpi}>
          <span className={styles.kpiLabel}>Faltas (7 días)</span>
          <span className={styles.kpiValue}>{data.noShows}</span>
          <span className={`${styles.kpiDelta} ${data.noShows > 0 ? styles.delta_down : ''}`}>
            {data.pastWeekCount > 0
              ? `${((data.noShows / data.pastWeekCount) * 100).toLocaleString('es-ES', { maximumFractionDigits: 1 })} % de las reservas pasadas`
              : 'Aún no hay reservas pasadas esta semana'}
          </span>
        </section>
      </div>

      <TodayOfferCard companyId={companyId} demo={Boolean(demo)} />

      <LuneliaImpactCard companyId={companyId} />

      <div className={styles.mainGrid}>
        <section className={`${styles.card} ${styles.serviceCard}`}>
          <div className={styles.cardHead}>
            <div>
              <h2 className={styles.cardTitle}>Servicio de hoy</h2>
              <span className={styles.cardMeta}>
                {data.todayActive.length} {data.todayActive.length === 1 ? 'reserva' : 'reservas'} · {data.guestsToday} {data.guestsToday === 1 ? 'comensal' : 'comensales'}
              </span>
            </div>
            <button type="button" className={styles.linkButton} onClick={() => onOpenTab('reservations')}>
              Ver reservas →
            </button>
          </div>
          {data.todayRows.length === 0 ? (
            <div className={styles.empty}>
              <p>Hoy no tienes reservas.</p>
              <button type="button" className={styles.secondaryButton} onClick={() => onOpenTab('reservations')}>
                Ir a reservas
              </button>
            </div>
          ) : (
            <div className={styles.tableWrap}>
              <table className={styles.table}>
                <thead>
                  <tr>
                    <th scope="col">Hora</th>
                    <th scope="col">Cliente</th>
                    <th scope="col">Pers.</th>
                    <th scope="col">Mesa</th>
                    <th scope="col">Detalles</th>
                    <th scope="col" className={styles.alignRight}>Estado</th>
                  </tr>
                </thead>
                <tbody>
                  {data.todayRows.map((row) => {
                    const status = reservationStatusView(row, now.getTime())
                    // Fianza solo si está en la tarjeta (o ya cobrada): una fallida o devuelta no cuenta.
                    const hasDeposit = Boolean(row.depositAmountCents)
                      && (row.depositStatus === 'authorized' || row.depositStatus === 'captured')
                    const tags = [
                      row.promotionId ? 'Promo' : '',
                      hasDeposit ? `Fianza ${formatNumber((row.depositAmountCents ?? 0) / 100)} €` : '',
                      row.customerUid ? '' : 'Sin cuenta',
                    ].filter(Boolean)
                    return (
                      <tr key={row.id} className={row.status === 'cancelled' ? styles.rowMuted : ''}>
                        <td className={styles.time}>{timeLabel(row.startTime)}</td>
                        <td>
                          <div className={styles.client}>
                            <span className={styles.avatar} aria-hidden="true">{initials(row.clientName || '?')}</span>
                            <div className={styles.clientText}>
                              <span className={styles.clientName}>{row.clientName || 'Cliente'}</span>
                              {row.notes ? <span className={styles.clientNote}>{row.notes}</span> : null}
                            </div>
                          </div>
                        </td>
                        <td className={styles.num}>{row.pax}</td>
                        <td>{tableName(row.tableId)}</td>
                        <td>
                          <div className={styles.tags}>
                            {tags.map((tag) => <span key={tag} className={styles.tag}>{tag}</span>)}
                          </div>
                        </td>
                        <td className={styles.alignRight}>
                          <span className={`${styles.status} ${styles[`status_${status.tone}`]}`}>{status.label}</span>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <div className={styles.sideColumn}>
          <section className={styles.card}>
            <h2 className={styles.cardTitle}>Requiere atención</h2>
            {data.attention.length === 0 ? (
              <p className={styles.allGood}>Todo al día. No hay nada pendiente.</p>
            ) : (
              <ul className={styles.attentionList}>
                {data.attention.map((item) => (
                  <li key={item.id}>
                    <button type="button" className={styles.attentionItem} onClick={() => (item.id === 'attendance' ? openPendingAttendance() : onOpenTab(item.tab))}>
                      <span className={`${styles.dot} ${styles[`dot_${item.tone}`]}`} aria-hidden="true" />
                      <span className={styles.attentionText}>
                        <span className={styles.attentionTitle}>{item.title}</span>
                        <span className={styles.attentionBody}>{item.body}</span>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className={styles.card}>
            <div className={styles.cardHeadInline}>
              <h2 className={styles.cardTitle}>Esta semana</h2>
              <span className={styles.cardMeta}>{data.weekTotal} {data.weekTotal === 1 ? 'reserva' : 'reservas'}</span>
            </div>
            <div className={styles.chart} role="img" aria-label={`Reservas por día: ${data.week.map((day) => `${day.label} ${day.count}`).join(', ')}`}>
              {data.week.map((day) => (
                <div key={day.label} className={styles.chartCol}>
                  <span className={styles.chartValue}>{day.count}</span>
                  <div
                    className={`${styles.chartBar} ${day.isToday ? styles.chartBarToday : ''}`}
                    style={{ height: `${Math.max(4, Math.round((day.count / data.weekMax) * 100))}%` }}
                  />
                  <span className={`${styles.chartLabel} ${day.isToday ? styles.chartLabelToday : ''}`}>{day.label}</span>
                </div>
              ))}
            </div>
          </section>
        </div>
      </div>

      <div className={styles.bottomGrid}>
        <section className={styles.card}>
          <div className={styles.cardHeadInline}>
            <h2 className={styles.cardTitle}>Promociones activas</h2>
            <button type="button" className={styles.linkButton} onClick={() => onOpenTab('clients-promotions')}>Gestionar</button>
          </div>
          {promotions === null ? (
            <p className={styles.allGood}>No se pudieron cargar tus promociones.</p>
          ) : data.activePromotions.length === 0 ? (
            <p className={styles.allGood}>No tienes promociones activas.</p>
          ) : (
            <ul className={styles.promoList}>
              {data.activePromotions.map((promo) => (
                <li key={promo.id} className={styles.promo}>
                  <div className={styles.promoHead}>
                    <span className={styles.promoIcon} aria-hidden="true">
                      <Ticket size={16} />
                    </span>
                    <span className={styles.promoName}>{promo.title}</span>
                    <span className={promo.used > 0 ? styles.promoCount : styles.promoCountZero}>
                      {promo.max ? `${promo.used} / ${promo.max}` : `${promo.used} ${promo.used === 1 ? 'uso' : 'usos'}`}
                    </span>
                  </div>
                  {promo.max ? (
                    <div className={styles.progress} aria-hidden="true">
                      <div className={styles.progressFill} style={{ width: `${Math.min(100, Math.round((promo.used / promo.max) * 100))}%` }} />
                    </div>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className={styles.card}>
          <h2 className={styles.cardTitle}>Actividad reciente</h2>
          {data.activity.length === 0 ? (
            <p className={styles.allGood}>Aún no hay actividad.</p>
          ) : (
            <ul className={styles.activityList}>
              {data.activity.map((item, index) => {
                const day = activityDayLabel(item.at, now)
                const showDay = index === 0 || activityDayLabel(data.activity[index - 1].at, now) !== day
                return (
                  <li key={item.id} className={styles.activityGroupItem}>
                    {showDay ? <span className={styles.activityDay}>{day}</span> : null}
                    <ActivityRow item={item} onOpen={() => onOpenTab(item.kind === 'review_received' ? 'clients-reviews' : 'reservations')} />
                  </li>
                )
              })}
            </ul>
          )}
        </section>

        <section className={styles.card}>
          <div className={styles.cardHeadInline}>
            <h2 className={styles.cardTitle}>Reseñas</h2>
            <span className={styles.cardMeta}>
              {data.average != null
                ? `${data.average.toLocaleString('es-ES', { maximumFractionDigits: 1 })} de media · ${data.reviewCount} ${data.reviewCount === 1 ? 'reseña' : 'reseñas'}`
                : 'Sin reseñas'}
            </span>
          </div>
          {reviews === null ? (
            <p className={styles.allGood}>No se pudieron cargar tus reseñas.</p>
          ) : data.latestReviews.length === 0 ? (
            <p className={styles.allGood}>Cuando tus clientes opinen, aparecerán aquí.</p>
          ) : (
            <ul className={styles.reviewList}>
              {data.latestReviews.map((review) => (
                <li key={review.id} className={styles.review}>
                  <div className={styles.reviewHead}>
                    <span className={styles.clientName}>{review.customerName || 'Cliente'}</span>
                    <span className={styles.stars} aria-label={`${review.rating} de 5`}>
                      {'★'.repeat(starCount(review.rating))}
                      <span className={styles.starsOff}>{'★'.repeat(5 - starCount(review.rating))}</span>
                    </span>
                  </div>
                  {/* Los productos y promos etiquetados vienen como [[p|…|nombre]]: se muestra solo el nombre. */}
                  {review.comment ? <p className={styles.reviewText}>{cleanReviewExcerpt(review.comment)}</p> : null}
                  {review.ownerReply ? (
                    <span className={styles.replied}>Respondida</span>
                  ) : (
                    <button type="button" className={styles.linkButton} onClick={() => onOpenTab('clients-reviews')}>
                      Responder
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  )
}

export default CompanyHome
