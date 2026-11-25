import { useId } from 'react'
import { ChefHat, Crown, Grape, PartyPopper, Star, Trophy, UtensilsCrossed, Wine } from 'lucide-react'
import type { CardFrameId } from '../data/cardFrames'
import styles from './FrameOrnaments.module.css'
import { cardFrameArt } from '../data/cardFrameArt'

/** Rama de laurel dorado (hojas a lo largo de un tallo curvo). */
function LaurelBranch({ className, flip = false }: { className?: string; flip?: boolean }) {
  const id = useId().replace(/:/g, '')
  const leaves = [
    { x: 30, y: 88, r: -40 },
    { x: 22, y: 74, r: -55 },
    { x: 18, y: 59, r: -70 },
    { x: 18, y: 44, r: -85 },
    { x: 22, y: 30, r: -100 },
    { x: 30, y: 17, r: -115 },
  ]
  return (
    <svg
      viewBox="0 0 60 100"
      className={className}
      style={flip ? { transform: 'scaleX(-1)' } : undefined}
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={`${id}-g`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#fff1b8" />
          <stop offset="0.5" stopColor="#d9a32e" />
          <stop offset="1" stopColor="#8a5a0a" />
        </linearGradient>
      </defs>
      <path d="M40 98 C 18 80, 12 40, 38 6" fill="none" stroke={`url(#${id}-g)`} strokeWidth="3" strokeLinecap="round" />
      {leaves.map((leaf) => (
        <g key={`${leaf.x}-${leaf.y}`}>
          <ellipse cx={leaf.x} cy={leaf.y} rx="6" ry="12" fill={`url(#${id}-g)`} transform={`rotate(${leaf.r} ${leaf.x} ${leaf.y})`} />
          <ellipse
            cx={leaf.x + 13}
            cy={leaf.y + 2}
            rx="5.5"
            ry="11"
            fill={`url(#${id}-g)`}
            transform={`rotate(${leaf.r + 80} ${leaf.x + 13} ${leaf.y + 2})`}
          />
        </g>
      ))}
    </svg>
  )
}

/** Hoja de parra. */
function VineLeaf({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 40 40" className={className} aria-hidden="true">
      <path
        d="M20 3 C 23 9, 30 6, 33 11 C 30 14, 37 18, 35 23 C 30 22, 30 29, 24 30 C 23 34, 21 37, 20 38 C 19 37, 17 34, 16 30 C 10 29, 10 22, 5 23 C 3 18, 10 14, 7 11 C 10 6, 17 9, 20 3 Z"
        fill="#5e8a3a"
        stroke="#3f6226"
        strokeWidth="1.2"
      />
      <path d="M20 8 V 34 M20 20 L 30 14 M20 20 L 10 14 M20 26 L 28 24 M20 26 L 12 24" stroke="#3f6226" strokeWidth="1" fill="none" />
    </svg>
  )
}

/**
 * Adornos que sobresalen del marco (copa, corona, uvas, gorro de chef…).
 * Se pone dentro de la caja de la tarjeta (position: relative) y escala con
 * su ancho. Los marcos de nivel no llevan adornos.
 */
/** Marco ilustrado: la imagen se escala para que su hueco coincida con la tarjeta. */
export function FrameArtImage({ frame }: { frame: CardFrameId }) {
  const art = cardFrameArt(frame)
  if (!art) return null
  const { left, top, right, bottom } = art.window
  const width = right - left
  const height = bottom - top
  const box = {
    width: `${100 / width}%`,
    height: `${100 / height}%`,
    left: `${(-left / width) * 100}%`,
    top: `${(-top / height) * 100}%`,
  }
  return (
    <span className={styles.layer} aria-hidden="true">
      <img
        src={art.src}
        alt=""
        className={`${styles.art} ${frame === 'champion' ? styles.artFire : ''}`}
        loading="lazy"
        decoding="async"
        style={box}
      />
      {/* Brillo que cruza el marco: recortado con la propia imagen para no salirse. */}
      {frame !== 'champion' ? (
        <span
          className={styles.artShine}
          style={{ ...box, WebkitMaskImage: `url(${art.src})`, maskImage: `url(${art.src})` }}
        />
      ) : null}
    </span>
  )
}

function FrameOrnaments({ frame, allowArt = true }: { frame: CardFrameId; allowArt?: boolean }) {
  // Si hay ilustración del marco, va ella; si no, los adornos dibujados.
  if (allowArt && cardFrameArt(frame)) return <FrameArtImage frame={frame} />
  switch (frame) {
    case 'laurel_trophy':
      return (
        <span className={`${styles.layer} ${styles.laurelTrophy}`} aria-hidden="true">
          <span className={styles.topCenter}>
            <LaurelBranch className={styles.branchLeft} />
            <Trophy className={styles.trophy} strokeWidth={1.6} />
            <LaurelBranch className={styles.branchRight} flip />
          </span>
          <LaurelBranch className={styles.cornerLeft} />
          <LaurelBranch className={styles.cornerRight} flip />
        </span>
      )
    case 'crown':
      return (
        <span className={`${styles.layer} ${styles.crown}`} aria-hidden="true">
          <span className={styles.crownTab}>
            <Crown className={styles.crownIcon} strokeWidth={1.8} />
          </span>
          <span className={styles.diamondTip} />
        </span>
      )
    case 'star':
      return (
        <span className={`${styles.layer} ${styles.star}`} aria-hidden="true">
          <span className={styles.starRow}>
            <Star className={styles.starSmall} />
            <Star className={styles.starBig} />
            <Star className={styles.starSmall} />
          </span>
        </span>
      )
    case 'chef':
      return (
        <span className={`${styles.layer} ${styles.chef}`} aria-hidden="true">
          <span className={styles.chefBadge}>
            <UtensilsCrossed className={styles.chefCutlery} strokeWidth={2.2} />
            <ChefHat className={styles.chefHat} strokeWidth={1.6} />
          </span>
          <span className={styles.herbLeft} />
          <span className={styles.herbRight} />
        </span>
      )
    case 'wood':
      return (
        <span className={`${styles.layer} ${styles.wood}`} aria-hidden="true">
          <span className={styles.plaque}>
            <UtensilsCrossed className={styles.plaqueIcon} strokeWidth={2.2} />
          </span>
          <span className={styles.sprig} />
        </span>
      )
    case 'vineyard':
      return (
        <span className={`${styles.layer} ${styles.vineyard}`} aria-hidden="true">
          <span className={styles.grapesTop}>
            <VineLeaf className={styles.leaf} />
            <Grape className={styles.grape} strokeWidth={1.6} />
          </span>
          <span className={styles.grapesBottom}>
            <Grape className={styles.grape} strokeWidth={1.6} />
            <VineLeaf className={styles.leaf} />
          </span>
          <Wine className={styles.wine} strokeWidth={1.6} />
        </span>
      )
    case 'ribbon':
      return (
        <span className={`${styles.layer} ${styles.ribbon}`} aria-hidden="true">
          <span className={styles.ribbonTop} />
          <span className={styles.ribbonBottom} />
        </span>
      )
    case 'wreath':
      return (
        <span className={`${styles.layer} ${styles.wreath}`} aria-hidden="true">
          <LaurelBranch className={styles.sideLeft} />
          <LaurelBranch className={styles.sideRight} flip />
          <Star className={styles.wreathStar} />
          <span className={styles.banner} />
        </span>
      )
    case 'confetti':
      return (
        <span className={`${styles.layer} ${styles.confetti}`} aria-hidden="true">
          <span className={styles.confettiDots} />
          <PartyPopper className={styles.popper} strokeWidth={1.8} />
        </span>
      )
    default:
      return null
  }
}

export default FrameOrnaments
