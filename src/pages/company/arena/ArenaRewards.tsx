import { CalendarHeart, Gift, Search, Sparkles, Trophy, UtensilsCrossed } from 'lucide-react'
import FrameOrnaments from '../../../components/FrameOrnaments'
import frameStyles from '../../../components/cardFrames.module.css'
import { cardFrameFor, frameHasOrnaments, type CardFrameId } from '../../../data/cardFrames'
import { cardFrameArt, frameArtOverhang, frameTopInset, frameStandsOut } from '../../../data/cardFrameArt'
import type { LeagueRow } from '../../../services/companyGamification'
import { CLOUDINARY_DISPLAY, optimizeCloudinaryUrl } from '../../../utils/cloudinaryUrl'
import { DEFAULT_LEAGUE_PRIZES, DEFAULT_PLAN_DISCOUNT_TIERS, rankRangeLabel, type LeaguePrizes } from './arenaUtils'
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
  const card = (
    <div className={`${styles.card} ${size === 'sm' ? styles.cardSm : ''} ${cardFrameArt(frame) ? '' : frameClass(frame)}`}>
      {photo ? (
        <img src={photo} alt="" className={styles.cardPhoto} loading="lazy" />
      ) : (
        <span className={styles.cardFallback} aria-hidden="true">
          <UtensilsCrossed size={size === 'sm' ? 22 : 34} strokeWidth={1.5} />
        </span>
      )}
      <span className={styles.cardShade} aria-hidden="true" />
      <span className={styles.cardName} style={{ marginTop: frameTopInset(frame) }}>{name}</span>
      {frame === 'champion' ? <span className={`${frameStyles.championRibbon} ${styles.cardRibbon}`}>🔥 Campeón</span> : null}
      {caption ? <span className={styles.cardCaption}>{caption}</span> : null}
    </div>
  )
  if (!frameStandsOut(frame, frameHasOrnaments)) return card
  // Los adornos sobresalen de la foto: van en una caja aparte, sin recortar.
  // Hueco abajo según lo que sobresale la ilustración (la cinta de la corona de laurel, por ejemplo).
  const cardWidth = size === 'sm' ? 112 : 168
  const overhang = frameArtOverhang(frame)
  return (
    <div
      className={`${styles.ornateWrap} ${size === 'sm' ? styles.ornateWrapSm : ''}`}
      style={overhang.bottom > 0 ? { marginBottom: Math.ceil(cardWidth * overhang.bottom) + 6 } : undefined}
    >
      {card}
      <FrameOrnaments frame={frame} />
    </div>
  )
}

/** Lo que gana el campeón de la ciudad cada mes (y el podio). Cifras de la base de datos. */
export function ChampionPrizes({ prizes = DEFAULT_LEAGUE_PRIZES }: { prizes?: LeaguePrizes }) {
  const championPrizes = [
    { icon: Sparkles, title: 'Borde de fuego', text: 'Tu tarjeta brilla en llamas en Explorar, en el mapa y en tu ficha todo el mes siguiente.' },
    { icon: Gift, title: 'Un mes gratis de tu plan', text: 'Si tienes Sala o Local, te lo descontamos de tu próximo cobro.' },
    { icon: Search, title: 'Primero en tu ciudad', text: 'Sales con prioridad en las búsquedas de tu ciudad mientras eres el campeón.' },
    { icon: Trophy, title: `Trofeo de oro y +${prizes.xp[0]} XP`, text: 'El trofeo se queda en tu ficha y el XP te sube de nivel.' },
  ]
  const podiumPrizes = [
    { place: '2.º', tone: 'silver', text: `Trofeo de plata en tu ficha, podio en la app y +${prizes.xp[1]} XP.` },
    { place: '3.º', tone: 'bronze', text: `Trofeo de bronce en tu ficha, podio en la app y +${prizes.xp[2]} XP.` },
    { place: 'Top 10', tone: 'plain', text: `Más arriba en las búsquedas de tu ciudad y +${prizes.top10Xp} XP.` },
  ]
  const planTiers = prizes.planDiscountTiers ?? DEFAULT_PLAN_DISCOUNT_TIERS
  return (
    <section className={`${styles.block} ${styles.championBlock}`}>
      <header className={styles.blockHead}>
        <span className={styles.kicker}>
          <CalendarHeart size={13} aria-hidden="true" /> Cada mes, en cada ciudad
        </span>
        <h3>Lo que gana el campeón</h3>
        <p>
          El 1.º de tu ciudad en «Más reservas» el día 1 a las 00:00, si compiten al menos {prizes.championMinRestaurants}{' '}
          locales. Para que una liga dé XP hacen falta {prizes.minRestaurants}.
        </p>
      </header>
      <ul className={styles.championList}>
        {championPrizes.map((prize) => (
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
        {podiumPrizes.map((prize) => (
          <li key={prize.place}>
            <span className={`${styles.placeTag} ${styles[`placeTag_${prize.tone}`]}`}>{prize.place}</span>
            {prize.text}
          </li>
        ))}
      </ul>
      <p className={styles.planPrizesTitle}>Descuento en tu plan (Sala o Local) por tu puesto en «Más reservas»</p>
      <ul className={`${styles.podiumPrizes} ${styles.planPrizes}`}>
        {planTiers.map((tier) => (
          <li key={tier.fromRank}>
            <span className={`${styles.placeTag} ${styles.placeTag_plain}`}>{rankRangeLabel(tier)}</span>
            {tier.percent >= 100 ? 'Un mes gratis de tu plan.' : `${tier.percent} % de descuento en un mes de tu plan.`}
          </li>
        ))}
      </ul>
      <p className={styles.planPrizesNote}>
        Cuenta si compiten al menos {prizes.championMinRestaurants} locales y quedas en la mitad de arriba de la liga.
      </p>
    </section>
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
