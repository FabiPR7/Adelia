import { useEffect, useState } from 'react'
import { Trophy } from 'lucide-react'
import BadgeMedal from '../BadgeMedal'
import frameStyles from '../cardFrames.module.css'
import { cardFrameFor, cardFrameName, frameHasOrnaments } from '../../data/cardFrames'
import FrameOrnaments from '../FrameOrnaments'
import styles from './RestaurantPrestige.module.css'

const API_BASE = import.meta.env.VITE_API_URL ?? ''

interface PrestigeData {
  level: number
  levelTitle: string
  prestige: { id: 'bronze' | 'silver' | 'gold' | 'diamond'; label: string }
  trophies: Array<{ month: string; league: 'reservations' | 'promotions' | 'rating' | 'rising'; rank: number }>
  badges: Array<{ id: string; name: string; tier: 'bronze' | 'silver' | 'gold' }>
  /** Las que el local eligió lucir (hasta 3). */
  showcase?: string[]
  champion?: boolean
  cardFrame?: string | null
}

const LEAGUE_NAME: Record<string, string> = {
  reservations: 'en reservas',
  promotions: 'en premios',
  rating: 'mejor valorado',
  rising: 'revelación',
}

const TIER_LABEL = { bronze: 'bronce', silver: 'plata', gold: 'oro' } as const
const TIER_ORDER = ['gold', 'silver', 'bronze']

function monthShort(month: string): string {
  const [year, mon] = month.split('-').map(Number)
  return new Date(year, mon - 1, 1).toLocaleDateString('es-ES', { month: 'long' })
}

/**
 * Vitrina del local en su ficha: su marco de Compite, el nivel, si es el
 * campeón del mes, sus trofeos y las insignias que ha elegido lucir.
 */
function RestaurantPrestige({ slug }: { slug: string }) {
  const [data, setData] = useState<PrestigeData | null>(null)

  useEffect(() => {
    if (!slug) return
    let cancelled = false
    fetch(`${API_BASE}/api/public/discovery/prestige/${encodeURIComponent(slug)}`)
      .then((response) => (response.ok ? response.json() : null))
      .then((json: PrestigeData | null) => {
        if (!cancelled) setData(json)
      })
      .catch(() => undefined)
    return () => {
      cancelled = true
    }
  }, [slug])

  if (!data) return null
  const trophies = data.trophies
    .filter((trophy) => trophy.rank >= 1 && trophy.rank <= 3)
    .slice(0, 3)
  const chosen = (data.showcase ?? [])
    .map((id) => data.badges.find((badge) => badge.id === id))
    .filter((badge): badge is PrestigeData['badges'][number] => Boolean(badge))
  const badges = (chosen.length > 0
    ? chosen
    : [...data.badges].sort((a, b) => TIER_ORDER.indexOf(a.tier) - TIER_ORDER.indexOf(b.tier))
  ).slice(0, 3)
  const frame = cardFrameFor({ prestigeLevel: data.level, leagueChampion: data.champion, cardFrame: data.cardFrame })
  const frameClass = frame !== 'none' ? `${frameStyles.frame} ${frameStyles[`frame_${frame}`]}` : ''

  return (
    <section className={`${styles.showcase} ${frameClass} ${frameHasOrnaments(frame) ? styles.showcaseOrnate : ''}`} aria-label="Prestigio del restaurante">
      {frameHasOrnaments(frame) ? <FrameOrnaments frame={frame} allowArt={false} /> : null}
      <div className={styles.head}>
        <span className={styles.kicker}>Liga Adelia</span>
        <strong className={styles.levelLine}>
          Nivel {data.level} · {data.levelTitle}
        </strong>
        <span className={styles.frameName}>
          {data.champion ? (
            <span className={frameStyles.championRibbon}>🔥 Campeón del mes</span>
          ) : frame !== 'none' ? (
            `Tarjeta de ${cardFrameName(frame).toLowerCase()}`
          ) : null}
        </span>
      </div>

      {trophies.length > 0 ? (
        <ul className={styles.trophies}>
          {trophies.map((trophy) => (
            <li key={`${trophy.month}-${trophy.league}`} className={styles[`rank_${trophy.rank}`]}>
              <Trophy size={15} aria-hidden="true" />
              {trophy.rank}.º {LEAGUE_NAME[trophy.league] ?? ''} · {monthShort(trophy.month)}
            </li>
          ))}
        </ul>
      ) : null}

      {badges.length > 0 ? (
        <ul className={styles.badges}>
          {badges.map((badge) => (
            <li key={badge.id}>
              <BadgeMedal id={badge.id} tier={badge.tier} size={46} />
              <span>
                <strong>{badge.name}</strong>
                <small>{TIER_LABEL[badge.tier]}</small>
              </span>
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  )
}

export default RestaurantPrestige
