import { CalendarHeart, Crown, Gift, Search, Sparkles, Trophy, UtensilsCrossed } from 'lucide-react'
import BadgeMedal from '../../../components/BadgeMedal'
import frameStyles from '../../../components/cardFrames.module.css'
import { useAuth } from '../../../context/AuthContext'
import { CARD_FRAMES, cardFrameFor, cardFrameName, type CardFrameId } from '../../../data/cardFrames'
import type { CompanyLeagueView, LeagueRow } from '../../../services/companyGamification'
import { CLOUDINARY_DISPLAY, optimizeCloudinaryUrl } from '../../../utils/cloudinaryUrl'
import { CHAMPION_MIN_RESTAURANTS_LABEL } from './arenaUtils'
import styles from './ArenaRewards.module.css'

function frameClass(frame: CardFrameId): string {
  return frame !== 'none' ? `${frameStyles.frame} ${frameStyles[`frame_${frame}`]}` : ''
}

/** Miniatura de la tarjeta del local, como la ven los clientes en Explorar. */
export function CardPreview({
  name,
  photoUrl,
  frame,
  size = 'md',
  caption,
}: {
  name: string
  photoUrl?: string | null
  frame: CardFrameId
  size?: 'sm' | 'md'
  caption?: string
}) {
  const photo = photoUrl ? optimizeCloudinaryUrl(photoUrl, CLOUDINARY_DISPLAY.photoPreview) : ''
  return (
    <div className={`${styles.card} ${size === 'sm' ? styles.cardSm : ''} ${frameClass(frame)}`}>
      {photo ? (
        <img src={photo} alt="" className={styles.cardPhoto} loading="lazy" />
      ) : (
        <span className={styles.cardFallback} aria-hidden="true">
          <UtensilsCrossed size={size === 'sm' ? 22 : 34} strokeWidth={1.5} />
        </span>
      )}
      <span className={styles.cardShade} aria-hidden="true" />
      <span className={styles.cardName}>{name}</span>
      {frame === 'champion' ? <span className={`${frameStyles.championRibbon} ${styles.cardRibbon}`}>🔥 Campeón</span> : null}
      {caption ? <span className={styles.cardCaption}>{caption}</span> : null}
    </div>
  )
}

const CHAMPION_PRIZES = [
  { icon: Sparkles, title: 'Borde de fuego', text: 'Tu tarjeta brilla en llamas en Explorar, en el mapa y en tu ficha todo el mes siguiente.' },
  { icon: Gift, title: 'Un mes gratis de tu plan', text: `Si tienes Sala o Local, no pagas el mes siguiente (en ligas con ${CHAMPION_MIN_RESTAURANTS_LABEL} locales o más).` },
  { icon: Search, title: 'Primero en tu ciudad', text: 'Sales con prioridad en las búsquedas de tu ciudad mientras eres el campeón.' },
  { icon: Trophy, title: 'Trofeo de oro y +500 XP', text: 'El trofeo se queda en tu ficha y el XP te sube de nivel.' },
]

const PODIUM_PRIZES = [
  { place: '2.º', tone: 'silver', text: 'Trofeo de plata en tu ficha, podio en la app y +300 XP.' },
  { place: '3.º', tone: 'bronze', text: 'Trofeo de bronce en tu ficha, podio en la app y +200 XP.' },
  { place: 'Top 10', tone: 'plain', text: 'Más arriba en las búsquedas de tu ciudad y +50 XP.' },
] as const

/**
 * «Premios»: qué se gana en Compite y cómo se ve. Todo lo que se consigue se
 * ve fuera: en la tarjeta del local, en el mapa y en su ficha.
 */
export function ArenaRewards({ data, onOpenShowcase }: { data: CompanyLeagueView; onOpenShowcase: () => void }) {
  const { company } = useAuth()
  const name = company?.name ?? 'Tu restaurante'
  const photo = company?.photos?.[0] ?? company?.logoUrl ?? null
  const level = data.level.level
  const current = cardFrameFor({ prestigeLevel: level, leagueChampion: data.champion })
  const nextLevelFrame = CARD_FRAMES.find((frame) => frame.minLevel != null && frame.minLevel > level)
  const showcase = (data.showcase ?? [])
    .map((id) => data.badges?.find((badge) => badge.id === id))
    .filter((badge): badge is NonNullable<typeof badge> => Boolean(badge && badge.tier))

  return (
    <>
      <section className={styles.hero}>
        <CardPreview name={name} photoUrl={photo} frame={current} />
        <div className={styles.heroText}>
          <span className={styles.kicker}>Así te ven tus clientes</span>
          <h2>
            {current === 'none' ? 'Tu tarjeta aún no tiene marco' : `Tarjeta de ${cardFrameName(current).toLowerCase()}`}
          </h2>
          <p>
            Todo lo que ganas en Compite se ve fuera: en tu tarjeta de Explorar, en el mapa y en tu ficha. Cuanto más
            subes, más destaca tu local frente a los demás.
          </p>
          {nextLevelFrame && current !== 'champion' ? (
            <p className={styles.next}>
              <Crown size={15} aria-hidden="true" /> Siguiente: <strong>{nextLevelFrame.name}</strong> al llegar al nivel{' '}
              {nextLevelFrame.minLevel} (vas por el {level}).
            </p>
          ) : null}
          {showcase.length > 0 ? (
            <div className={styles.heroBadges}>
              {showcase.map((badge) => (
                <BadgeMedal key={badge.id} id={badge.id} tier={badge.tier} size={40} label={badge.name} />
              ))}
              <button type="button" className={styles.linkButton} onClick={onOpenShowcase}>
                Cambiar las insignias que luces
              </button>
            </div>
          ) : (
            <button type="button" className={styles.linkButton} onClick={onOpenShowcase}>
              Elige las insignias que luces en tu ficha
            </button>
          )}
        </div>
      </section>

      <section className={styles.block}>
        <header className={styles.blockHead}>
          <span className={styles.kicker}>Marcos de tarjeta</span>
          <h3>Bordes que se ganan</h3>
        </header>
        <div className={styles.frames}>
          {CARD_FRAMES.map((frame) => {
            const unlocked = frame.id === 'champion' ? data.champion === true : level >= (frame.minLevel ?? 99)
            return (
              <div key={frame.id} className={`${styles.frameItem} ${unlocked ? '' : styles.frameLocked}`}>
                <CardPreview name={name} photoUrl={photo} frame={frame.id} size="sm" />
                <strong>{frame.name}</strong>
                <span>{frame.unlock}</span>
                <span className={unlocked ? styles.stateOn : styles.stateOff}>
                  {unlocked ? (frame.id === current ? 'Lo llevas puesto' : 'Conseguido') : 'Por conseguir'}
                </span>
              </div>
            )
          })}
        </div>
      </section>

      <section className={`${styles.block} ${styles.championBlock}`}>
        <header className={styles.blockHead}>
          <span className={styles.kicker}>
            <CalendarHeart size={13} aria-hidden="true" /> Cada mes, en cada ciudad
          </span>
          <h3>Lo que gana el campeón</h3>
          <p>El 1.º de tu ciudad en «Más reservas» el día 1 a las 00:00.</p>
        </header>
        <ul className={styles.championList}>
          {CHAMPION_PRIZES.map((prize) => (
            <li key={prize.title}>
              <span className={styles.championIcon} aria-hidden="true">
                <prize.icon size={18} />
              </span>
              <span>
                <strong>{prize.title}</strong>
                {prize.text}
              </span>
            </li>
          ))}
        </ul>
        <ul className={styles.podiumPrizes}>
          {PODIUM_PRIZES.map((prize) => (
            <li key={prize.place}>
              <span className={`${styles.placeTag} ${styles[`placeTag_${prize.tone}`]}`}>{prize.place}</span>
              {prize.text}
            </li>
          ))}
        </ul>
      </section>
    </>
  )
}

/* ---------- Podio de las clasificaciones ---------- */

const PLACE_LABEL = ['1.º', '2.º', '3.º']

/** Podio con los tres primeros: su tarjeta con su marco, puesto y resultado. */
export function LeaguePodium({ rows }: { rows: LeagueRow[] }) {
  const top = rows.slice(0, 3)
  if (top.length === 0) return null
  // Orden visual: 2.º, 1.º, 3.º (el ganador en el centro y más alto).
  const order = [top[1], top[0], top[2]].filter((row): row is LeagueRow => Boolean(row))
  return (
    <ol className={styles.podium} aria-label="Podio">
      {order.map((row) => (
        <li key={row.companyId} className={`${styles.step} ${styles[`step_${row.rank}`]} ${row.isMe ? styles.stepMe : ''}`}>
          <CardPreview
            name={row.name}
            photoUrl={row.photoUrl}
            frame={row.rank === 1 ? 'champion' : cardFrameFor({ prestigeLevel: row.level })}
            size="sm"
          />
          <span className={styles.stepPlace}>{PLACE_LABEL[row.rank - 1]}</span>
          <strong className={styles.stepName}>
            {row.name}
            {row.isMe ? ' (tú)' : ''}
          </strong>
          <span className={styles.stepResult}>{row.display}</span>
          <span className={styles.stepBase} aria-hidden="true" />
        </li>
      ))}
    </ol>
  )
}

/* ---------- Piezas pequeñas: miniatura con foto y trofeo ---------- */

/** Foto del local (o cubiertos) con su marco; «Tú» en naranja para el propio local. */
export function MiniThumb({
  photoUrl,
  level,
  me = false,
  champion = false,
  size = 52,
}: {
  photoUrl?: string | null
  level?: number
  me?: boolean
  champion?: boolean
  size?: number
}) {
  const frame = cardFrameFor({ prestigeLevel: level, leagueChampion: champion })
  const photo = photoUrl ? optimizeCloudinaryUrl(photoUrl, CLOUDINARY_DISPLAY.photoThumb) : ''
  return (
    <span
      className={`${styles.thumb} ${me && !photo ? styles.thumbMe : ''} ${frameClass(frame)}`}
      style={{ width: size, height: size, fontSize: size * 0.36 }}
      aria-hidden="true"
    >
      {photo ? <img src={photo} alt="" loading="lazy" /> : me ? 'TÚ' : <UtensilsCrossed size={Math.round(size * 0.42)} strokeWidth={1.6} />}
    </span>
  )
}

/** Trofeo de un puesto: copa y «1.º» en oro, plata o bronce (sin círculos). */
export function TrophyTag({ rank }: { rank: number }) {
  const tone = rank >= 1 && rank <= 3 ? String(rank) : 'other'
  return (
    <span className={`${styles.trophy} ${styles[`trophy_${tone}`]}`}>
      <Trophy size={16} aria-hidden="true" />
      {rank}.º
    </span>
  )
}

export const rewardStyles = styles
