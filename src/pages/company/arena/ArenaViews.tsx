import { useEffect, useMemo, useState } from 'react'
import { ShieldCheck } from 'lucide-react'
import BadgeMedal from '../../../components/BadgeMedal'
import { LeaguePodium, TrophyTag, rewardStyles } from './ArenaRewards'
import MissionIcon from '../../../components/MissionIcon'
import { COMPANY_LEVELS, getCompanyLevelForXp } from '../../../data/companyGamificationCatalog'
import type { useCompanyGamification } from '../../../hooks/useCompanyGamification'
import { fetchCompanyLeague, type CompanyLeagueView, type LeagueId } from '../../../services/companyGamification'
import type { MissionProgress } from '../../../types/gamification'
import {
  DEFAULT_PLAN_DISCOUNT_TIERS,
  LEAGUE_SHORT,
  TIERS,
  leaguePrizes,
  monthLabel,
  planDiscountLabel,
  rankRangeLabel,
  type LeaguePrizes,
  prestigeTone,
  shiftMonth,
} from './arenaUtils'
import styles from './Arena.module.css'
import { formatNumber } from '../../../utils/formatNumber'

type Gamification = ReturnType<typeof useCompanyGamification>

/** Lo que se gana cada mes, con las cifras de la base de datos (antes, escritas a mano). */
function prizeLines(prizes: LeaguePrizes) {
  return [
    { place: 1, text: `Trofeo de oro y +${prizes.xp[0]} XP. En «Más reservas» (con ${prizes.championMinRestaurants} locales o más): campeón, con borde de fuego y prioridad en tu ciudad.` },
    { place: 2, text: `Trofeo de plata en tu ficha, podio en la app y +${prizes.xp[1]} XP.` },
    { place: 3, text: `Trofeo de bronce en tu ficha, podio en la app y +${prizes.xp[2]} XP.` },
    { place: 10, text: `Top 10: más arriba en las búsquedas de tu ciudad y +${prizes.top10Xp} XP.` },
    {
      place: 0,
      text: `En «Más reservas», descuento en tu plan: ${(prizes.planDiscountTiers ?? DEFAULT_PLAN_DISCOUNT_TIERS)
        .map((tier) => `${rankRangeLabel(tier)}, ${planDiscountLabel(tier.percent)}`)
        .join(' · ')} (con ${prizes.championMinRestaurants} locales o más, en la mitad de arriba).`,
    },
  ]
}

/* ---------- Clasificaciones ---------- */

export function ArenaStandings({ initial, league }: { initial: CompanyLeagueView; league: LeagueId | null }) {
  const [month, setMonth] = useState(initial.month)
  const [data, setData] = useState(initial)
  const [loading, setLoading] = useState(false)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [scope, setScope] = useState<'city' | 'spain'>(initial.city ? 'city' : 'spain')
  const [leagueId, setLeagueId] = useState<LeagueId>(league ?? 'reservations')

  useEffect(() => {
    if (month === data.month) return
    let cancelled = false
    setLoading(true)
    setLoadError(null)
    fetchCompanyLeague(month)
      .then((view) => {
        if (!cancelled) setData(view)
      })
      // Si falla, el selector vuelve al mes que se ve (antes enseñaba otro mes con estos datos).
      .catch(() => {
        if (cancelled) return
        setLoadError('No se pudo cargar ese mes. Inténtalo en un momento.')
        setMonth(data.month)
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [month, data.month])

  const boards = useMemo(
    () => (scope === 'city' ? data.city?.boards : data.spain.boards) ?? [],
    [data, scope],
  )
  const board = boards.find((item) => item.id === leagueId) ?? boards[0] ?? null
  const monthOptions = Array.from({ length: 6 }, (_, index) => shiftMonth(initial.currentMonth, -index))
  const scopeName = scope === 'city' ? data.city?.name || 'tu ciudad' : 'España'
  const isCurrent = data.month === data.currentMonth

  return (
    <>
      <div className={styles.toolbar}>
        {data.city ? (
          <div className={styles.seg} role="group" aria-label="Zona">
            <button type="button" aria-pressed={scope === 'city'} className={scope === 'city' ? styles.segBtnOn : styles.segBtn} onClick={() => setScope('city')}>
              {data.city.name || 'Mi ciudad'}
            </button>
            <button type="button" aria-pressed={scope === 'spain'} className={scope === 'spain' ? styles.segBtnOn : styles.segBtn} onClick={() => setScope('spain')}>
              España
            </button>
          </div>
        ) : null}
        <div className={styles.seg} role="group" aria-label="Liga">
          {(['reservations', 'promotions', 'rating', 'rising'] as LeagueId[]).map((id) => (
            <button key={id} type="button" aria-pressed={leagueId === id} className={leagueId === id ? styles.segBtnOn : styles.segBtn} onClick={() => setLeagueId(id)}>
              {LEAGUE_SHORT[id]}
            </button>
          ))}
        </div>
        <select className={styles.select} value={month} onChange={(event) => setMonth(event.target.value)} aria-label="Mes">
          {monthOptions.map((option) => (
            <option key={option} value={option}>
              {monthLabel(option)}{option === initial.currentMonth ? ' (en curso)' : ''}
            </option>
          ))}
        </select>
        {loading ? <span className={styles.muted}>Cargando…</span> : null}
        {loadError ? <span className={styles.muted} role="alert">{loadError}</span> : null}
      </div>

      <section className={styles.grid2}>
        <div className={styles.card}>
          <div className={styles.cardHead}>
            <div>
              <span className={styles.kicker}>{scopeName} · {isCurrent ? 'en juego' : 'mes cerrado'}</span>
              <h2 style={{ fontSize: '1.3rem', fontWeight: 800 }}>{board?.name ?? 'Liga'}</h2>
              <span className={styles.small}>{board?.rule}</span>
            </div>
            <span className={styles.muted}>{board?.total ?? 0} {board?.total === 1 ? 'restaurante' : 'restaurantes'}</span>
          </div>
          {!board || board.top.length === 0 ? (
            <p className={styles.empty}>Todavía nadie puntúa en esta liga. ¡El primero en moverse se lleva el podio!</p>
          ) : (
            <>
            <LeaguePodium rows={board.top} />
            <div className={styles.tableWrap}>
              <table className={styles.table}>
                <thead>
                  <tr>
                    <th scope="col">Puesto</th>
                    <th scope="col">Restaurante</th>
                    <th scope="col">Nivel</th>
                    <th scope="col" className={styles.right}>Resultado</th>
                  </tr>
                </thead>
                <tbody>
                  {board.top.map((row) => (
                    <tr key={row.companyId} className={row.isMe ? styles.rowMe : ''}>
                      <td><span className={rewardStyles.rankNum}>{row.rank}.º</span></td>
                      <td>
                        <span className={styles.restName}>{row.name}{row.isMe ? ' (tú)' : ''}</span>
                        <span className={styles.restMeta}>{row.municipality}</span>
                      </td>
                      <td>
                        <span className={`${styles.tierPill} ${styles[`tierPill_${prestigeTone(row.level)}`]}`}>Nv. {row.level}</span>
                      </td>
                      <td className={`${styles.right} ${styles.result}`}>{row.display}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            </>
          )}
          {board?.me && board.me.rank > 10 ? (
            <p className={styles.small}>Tú vas <strong>{board.me.rank}.º</strong> con {board.me.display}.</p>
          ) : null}
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
          <div className={styles.card}>
            <span className={styles.kicker}>Lo que se gana cada mes</span>
            <ul className={styles.prizeList}>
              {prizeLines(leaguePrizes(data)).map((prize) => (
                <li key={prize.place}>
                  {prize.place === 10 ? (
                    <span className={rewardStyles.rankNum}>Top 10</span>
                  ) : prize.place === 0 ? (
                    <span className={rewardStyles.rankNum}>Plan</span>
                  ) : (
                    <TrophyTag rank={prize.place} />
                  )}
                  <span>{prize.text}</span>
                </li>
              ))}
            </ul>
          </div>
          <div className={styles.card}>
            <span className={styles.kicker}><ShieldCheck size={13} aria-hidden="true" /> Juego limpio</span>
            <p className={styles.small}>
              Cuentan las reservas que marcas como «Asistió». De un mismo cliente cuentan como mucho 4 al mes, y en empate
              gana quien tenga menos faltas. «Mejor valorado» necesita 5 reseñas del mes y «Revelación», 5 asistencias.
              Una liga con menos de {leaguePrizes(data).minRestaurants} locales no da XP.
            </p>
          </div>
        </div>
      </section>
    </>
  )
}

/* ---------- Retos ---------- */

type ChallengeTab = 'weekly' | 'monthly' | 'done' | 'achievements'

function MissionRows({ items, empty }: { items: MissionProgress[]; empty: string }) {
  if (items.length === 0) return <p className={styles.empty}>{empty}</p>
  return (
    <ul className={styles.missionList}>
      {items.map((item) => (
        <li key={`${item.mission.cadence}-${item.mission.id}`} className={`${styles.mission} ${item.completed ? styles.missionDone : ''}`}>
          <span className={styles.missionIcon}><MissionIcon mission={item.mission} size="sm" /></span>
          <div className={styles.missionBody}>
            <div className={styles.missionHead}>
              <strong>{item.mission.name}</strong>
              <span>{item.completed ? 'Hecho' : `${item.current} / ${item.mission.target}`}</span>
            </div>
            <p className={styles.missionDesc}>{item.mission.description}</p>
            <div className={styles.track} aria-hidden="true">
              <div className={styles.fill} style={{ width: `${Math.round(item.progress * 100)}%` }} />
            </div>
          </div>
          <span className={styles.missionXp}>+{item.mission.xp} XP</span>
        </li>
      ))}
    </ul>
  )
}

export function ArenaChallenges({ gamification }: { gamification: Gamification }) {
  const [tab, setTab] = useState<ChallengeTab>('weekly')
  const chest = gamification.weeklyBonus
  const done = [...gamification.weeklyProgress, ...gamification.monthlyProgress].filter((item) => item.completed)
  const achievementsDone = gamification.historicalProgress.filter((item) => item.completed).length
  const tabs: Array<[ChallengeTab, string]> = [
    ['weekly', `Semana · ${gamification.weeklyProgress.filter((item) => item.completed).length}/${gamification.weeklyProgress.length}`],
    ['monthly', `Mes · ${gamification.monthlyProgress.filter((item) => item.completed).length}/${gamification.monthlyProgress.length}`],
    ['done', 'Completados'],
    ['achievements', `Logros · ${achievementsDone}/${gamification.historicalProgress.length}`],
  ]

  return (
    <>
      <div className={`${styles.chest} ${chest.bonusEarned ? styles.chestOpen : ''}`}>
        <span>
          {chest.bonusEarned ? (
            <><strong>¡Cofre semanal abierto!</strong> El lunes empieza otro.</>
          ) : (
            <>Completa <strong>{chest.target} retos de la semana</strong> y abre el cofre. Se renueva cada lunes.</>
          )}
        </span>
        <span className={styles.chestDots} aria-label={`${chest.completedCount} de ${chest.target}`}>
          {Array.from({ length: chest.target }, (_, index) => (
            <span key={index} className={`${styles.chestDot} ${index < chest.completedCount ? styles.chestDotOn : ''}`} />
          ))}
        </span>
        <span className={styles.chestXp}>+{chest.bonusXp} XP</span>
      </div>

      <div className={styles.card}>
        <div className={styles.cardHead}>
          <span className={styles.kicker}>Tus retos</span>
          <div className={`${styles.seg} ${styles.segFour}`} role="tablist" aria-label="Tipo de retos">
            {tabs.map(([id, label]) => (
              <button key={id} type="button" role="tab" aria-selected={tab === id} className={tab === id ? styles.segBtnOn : styles.segBtn} onClick={() => setTab(id)}>
                {label}
              </button>
            ))}
          </div>
        </div>
        {tab === 'weekly' ? <MissionRows items={gamification.weeklyProgress} empty="No hay retos esta semana." /> : null}
        {tab === 'monthly' ? <MissionRows items={gamification.monthlyProgress} empty="No hay retos este mes." /> : null}
        {tab === 'done' ? <MissionRows items={done} empty="Aún no has completado retos de este periodo." /> : null}
        {tab === 'achievements' ? <MissionRows items={gamification.historicalProgress} empty="Todavía no hay logros." /> : null}
      </div>
    </>
  )
}

/* ---------- Insignias y niveles (en «Perfil competidor») ---------- */

export function ArenaBadges({ data }: { data: CompanyLeagueView }) {
  const level = getCompanyLevelForXp(data.level.xp)
  const badges = data.badges ?? []
  const earned = badges.filter((badge) => badge.tier).length
  const tierName = { bronze: 'Bronce', silver: 'Plata', gold: 'Oro' } as const

  return (
    <>
      <section className={styles.card}>
        <div className={styles.cardHead}>
          <span className={styles.kicker}>Insignias</span>
          <span className={styles.muted}>
            {earned} de {badges.length} conseguidas · algunas dan marcos nuevos
          </span>
        </div>
        <div className={styles.badgeGrid}>
          {badges.map((badge) => {
            const target = badge.next ?? badge.thresholds[2]
            const pct = Math.min(100, Math.round((badge.value / Math.max(1, target)) * 100))
            const nextName = badge.tier === 'silver' ? 'oro' : badge.tier === 'bronze' ? 'plata' : 'bronce'
            return (
              <div key={badge.id} className={`${styles.badge} ${badge.tier ? '' : styles.badgeLocked}`}>
                <div className={styles.badgeHead}>
                  <BadgeMedal id={badge.id} tier={badge.tier} size={54} />
                  <div>
                    <strong>{badge.name}</strong>
                    <span>{badge.tier ? tierName[badge.tier] : 'Sin conseguir'}</span>
                  </div>
                </div>
                <span className={styles.badgeDesc}>{badge.description}</span>
                <div className={styles.track} aria-hidden="true">
                  <div className={styles.fill} style={{ width: `${pct}%` }} />
                </div>
                <span className={styles.badgeProgress}>
                  {badge.next == null
                    ? 'Oro conseguido'
                    : `${formatNumber(badge.value)} / ${formatNumber(badge.next)} para ${nextName}`}
                </span>
              </div>
            )
          })}
        </div>
      </section>

      <section className={styles.card}>
        <div className={styles.cardHead}>
          <span className={styles.kicker}>Niveles de prestigio</span>
          <span className={styles.muted}>Tu nivel se ve en tu ficha y en Explorar</span>
        </div>
        <div className={styles.tiers}>
          {TIERS.map((tier) => {
            const levels = tier.levels as readonly number[]
            return (
              <div key={tier.id} className={`${styles.tier} ${levels.includes(level.level) ? styles.tierOn : ''}`}>
                <span className={`${styles.tierPill} ${styles[`tierPill_${tier.id}`]}`}>{tier.label}</span>
                <ul className={styles.tierLevels}>
                  {COMPANY_LEVELS.filter((item) => levels.includes(item.level)).map((item) => (
                    <li
                      key={item.level}
                      className={item.level === level.level ? styles.tierLevelOn : item.level < level.level ? styles.tierLevelDone : ''}
                    >
                      <b>{item.level}</b>
                      <span>{item.title}</span>
                      <span>{formatNumber(item.minXp)}</span>
                    </li>
                  ))}
                </ul>
                <ul className={styles.tierPerks}>
                  {tier.perks.map((perk) => <li key={perk}>✓ {perk}</li>)}
                </ul>
              </div>
            )
          })}
        </div>
      </section>
    </>
  )
}
