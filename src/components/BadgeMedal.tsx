import { useId } from 'react'
import {
  CalendarCheck,
  Crown,
  Flame,
  Heart,
  Magnet,
  MessageCircleReply,
  Star,
  Trophy,
  Users,
  type LucideIcon,
} from 'lucide-react'
import styles from './BadgeMedal.module.css'

export type BadgeMedalTier = 'bronze' | 'silver' | 'gold' | null

/** Dibujo de cada insignia de Compite (el id viene del servidor). */
const BADGE_ICONS: Record<string, LucideIcon> = {
  centenario: Users,
  impecable: Star,
  iman: Magnet,
  sin_faltas: CalendarCheck,
  podio: Crown,
  leyenda: Flame,
  respuesta: MessageCircleReply,
  favorito: Heart,
  /** Trofeo del podio de la liga (oro, plata o bronce según el puesto). */
  trophy: Trophy,
}

const METALS = {
  gold: { light: '#fff1b8', mid: '#e0a92a', dark: '#8a5a0a', ink: '#5b3a05' },
  silver: { light: '#ffffff', mid: '#b9c2cc', dark: '#6b7480', ink: '#36404c' },
  bronze: { light: '#ffd7b0', mid: '#c27a45', dark: '#6e3a18', ink: '#4a250d' },
  locked: { light: '#f1ede8', mid: '#cfc7bd', dark: '#9a9088', ink: '#7d746b' },
} as const

interface BadgeMedalProps {
  id: string
  tier: BadgeMedalTier
  size?: number
  /** Texto para lectores de pantalla; si no, es decorativa. */
  label?: string
}

/**
 * Insignia con forma de escudo, metal según el nivel (bronce, plata u oro) y
 * su dibujo en el centro. Las de oro llevan un brillo que pasa.
 */
function BadgeMedal({ id, tier, size = 64, label }: BadgeMedalProps) {
  const gradientId = useId().replace(/:/g, '')
  const metal = METALS[tier ?? 'locked']
  const Icon = BADGE_ICONS[id] ?? Star

  return (
    <span
      className={`${styles.medal} ${tier ? styles[`tier_${tier}`] : styles.locked}`}
      style={{ width: size, height: size * 1.12 }}
      role={label ? 'img' : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
    >
      <svg viewBox="0 0 100 112" className={styles.shape} aria-hidden="true">
        <defs>
          <linearGradient id={`${gradientId}-rim`} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor={metal.light} />
            <stop offset="0.45" stopColor={metal.mid} />
            <stop offset="1" stopColor={metal.dark} />
          </linearGradient>
          <radialGradient id={`${gradientId}-face`} cx="0.35" cy="0.3" r="0.9">
            <stop offset="0" stopColor={metal.light} />
            <stop offset="0.55" stopColor={metal.mid} />
            <stop offset="1" stopColor={metal.dark} />
          </radialGradient>
        </defs>
        {/* Escudo: borde de metal y cara con relieve. */}
        <path
          d="M50 3 L93 18 V52 C93 79 74 99 50 109 C26 99 7 79 7 52 V18 Z"
          fill={`url(#${gradientId}-rim)`}
        />
        <path
          d="M50 12 L85 24 V52 C85 74 69 91 50 100 C31 91 15 74 15 52 V24 Z"
          fill={`url(#${gradientId}-face)`}
        />
        <path
          d="M50 12 L85 24 V40 C66 34 34 34 15 40 V24 Z"
          fill="#ffffff"
          opacity="0.22"
        />
      </svg>
      <span className={styles.icon} style={{ color: metal.ink }}>
        <Icon size={Math.round(size * 0.4)} strokeWidth={2.2} aria-hidden="true" />
      </span>
      {tier === 'gold' ? <span className={styles.shine} aria-hidden="true" /> : null}
    </span>
  )
}

export default BadgeMedal
