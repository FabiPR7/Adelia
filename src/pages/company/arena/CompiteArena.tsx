import { useEffect, useRef, useState } from 'react'
import { BarChart3, CalendarDays, Crown, LayoutDashboard, Target, Trophy, Users, type LucideIcon } from 'lucide-react'
import { useCompanyGamification } from '../../../hooks/useCompanyGamification'
import { useCompanyNotifications } from '../../../hooks/useCompanyNotifications'
import { fetchCompanyLeague, type CompanyLeagueView, type LeagueId } from '../../../services/companyGamification'
import type { CompanyTab } from '../../../types/company'
import ArenaHome from './ArenaHome'
import { ArenaBadges, ArenaChallenges, ArenaStandings } from './ArenaViews'
import { ChampionPrizes } from './ArenaRewards'
import CompetitorProfile from './CompetitorProfile'
import DesignRewards from './DesignRewards'
import { leaguePrizes, monthName, type ArenaView } from './arenaUtils'
import styles from './Arena.module.css'

const VIEWS: Array<{ id: ArenaView; label: string; icon: LucideIcon }> = [
  { id: 'arena', label: 'Resumen', icon: LayoutDashboard },
  { id: 'standings', label: 'Clasificación', icon: BarChart3 },
  { id: 'challenges', label: 'Retos', icon: Target },
]

/** «30/11/2026»: último día de la temporada (el mes en curso). */
function seasonEnd(month: string): string {
  const [year, mon] = month.split('-').map(Number)
  const last = new Date(year, mon, 0)
  return last.toLocaleDateString('es-ES', { day: '2-digit', month: '2-digit', year: 'numeric' })
}

interface CompiteArenaProps {
  initialView?: ArenaView
  onOpenTab: (tab: CompanyTab) => void
}

/** Compite: la Liga Lunelia vista como una arena, aparte del resto del panel. */
export default function CompiteArena({ initialView = 'arena', onOpenTab }: CompiteArenaProps) {
  const [view, setView] = useState<ArenaView>(initialView)
  const [league, setLeague] = useState<LeagueId | null>(null)
  const [data, setData] = useState<CompanyLeagueView | null>(null)
  const [error, setError] = useState<string | null>(null)
  const gamification = useCompanyGamification(true)
  const { notifications } = useCompanyNotifications()

  // Al cambiar de pestaña (no al montar: ahí ya se eligió la vista inicial).
  const shownInitial = useRef(initialView)
  useEffect(() => {
    if (shownInitial.current === initialView) return
    shownInitial.current = initialView
    setView(initialView)
  }, [initialView])

  useEffect(() => {
    let cancelled = false
    fetchCompanyLeague()
      .then((view) => {
        if (!cancelled) setData(view)
      })
      .catch(() => {
        if (!cancelled) setError('No se pudo cargar la liga. Inténtalo en un momento.')
      })
    return () => {
      cancelled = true
    }
  }, [])

  const openView = (next: ArenaView, nextLeague?: LeagueId) => {
    // Marcos y vitrina viven ahora en «Perfil competidor».
    if (next === 'rewards' || next === 'showcase' || next === 'profile') {
      onOpenTab('compite-profile')
      return
    }
    if (nextLeague) setLeague(nextLeague)
    setView(next)
  }
  const isProfile = view === 'profile'

  const cityName = data?.city?.name || 'España'
  // Locales que compiten este mes en tu zona (el mayor de las 4 ligas).
  const competitors = data
    ? Math.max(0, ...((data.city?.boards ?? data.spain.boards ?? []).map((board) => board.total)))
    : 0

  return (
    <div className={styles.arena}>
      <div className={styles.inner}>
        <header className={styles.banner}>
          <Trophy size={170} strokeWidth={1} className={styles.bannerTrophy} aria-hidden="true" />
          <div className={styles.bannerBrand}>
            <span className={styles.bannerIcon}>{isProfile ? <Crown size={30} aria-hidden="true" /> : <Trophy size={30} aria-hidden="true" />}</span>
            <div>
              <h1 className={styles.bannerTitle}>{isProfile ? 'Perfil competidor' : 'Arena'}</h1>
              <span className={styles.bannerSub}>
                Temporada {data ? `${monthName(data.currentMonth)} de ${data.currentMonth.slice(0, 4)}` : '…'} · {cityName}
              </span>
            </div>
          </div>
          <div className={styles.bannerStats}>
            <span className={styles.bannerStat}>
              <Users size={20} aria-hidden="true" />
              <span><strong>{competitors}</strong> {competitors === 1 ? 'restaurante' : 'restaurantes'}<br />en competición</span>
            </span>
            <span className={styles.bannerStat}>
              <CalendarDays size={20} aria-hidden="true" />
              <span>Finaliza el<br /><strong>{data ? seasonEnd(data.currentMonth) : '…'}</strong></span>
            </span>
            <span className={styles.bannerLive}><span aria-hidden="true" /> En marcha</span>
          </div>
        </header>
        {isProfile ? null : <nav className={styles.tabs} aria-label="Secciones de Compite">
          {VIEWS.map((item) => (
            <button
              key={item.id}
              type="button"
              aria-current={view === item.id ? 'page' : undefined}
              className={view === item.id ? styles.tabOn : styles.tab}
              onClick={() => openView(item.id)}
            >
              <item.icon size={18} aria-hidden="true" />
              {item.label}
            </button>
          ))}
        </nav>}

        {data?.fraudBan ? (
          <div className={styles.error} role="alert">
            ⚠️ Tu Compite está en pausa hasta el {new Date(data.fraudBan.until).toLocaleDateString('es-ES', { day: 'numeric', month: 'long' })}:
            {' '}{data.fraudBan.reason}. Mientras tanto no sales en la liga ni se ven tus premios. Si crees que es un error,
            escríbenos a contacto@adeliareservas.com.
          </div>
        ) : null}

        {view === 'challenges' ? (
          gamification.loading ? (
            <p className={styles.loading}>Cargando retos…</p>
          ) : (
            <ArenaChallenges gamification={gamification} />
          )
        ) : !data ? (
          <p className={error ? styles.error : styles.loading} role={error ? 'alert' : undefined}>
            {error ?? 'Preparando la arena…'}
          </p>
        ) : view === 'arena' ? (
          <ArenaHome
            data={data}
            gamification={gamification}
            notifications={notifications}
            onView={openView}
            onOpenTab={onOpenTab}
          />
        ) : isProfile ? (
          <>
            <CompetitorProfile
              data={data}
              onFrameChange={(cardFrame) => setData((current) => (current ? { ...current, cardFrame } : current))}
              onShowcaseChange={(showcase) => setData((current) => (current ? { ...current, showcase } : current))}
            />
            <DesignRewards />
            <ChampionPrizes prizes={leaguePrizes(data)} />
            <ArenaBadges data={data} />
          </>
        ) : (
          <ArenaStandings key={league ?? 'all'} initial={data} league={league} />
        )}
      </div>
    </div>
  )
}
