import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { Heart, Loader2, MapPin, SlidersHorizontal, UtensilsCrossed } from 'lucide-react'
import styles from './DiscoveryIconButton.module.css'

// Fila de Buscar: «Buscar» y al lado solo iconos (como la app).

interface IconButtonProps {
  label: string
  active?: boolean
  disabled?: boolean
  badge?: number
  onClick: () => void
  children: ReactNode
  hasPopup?: boolean
}

function IconButton({ label, active = false, disabled, badge, onClick, children, hasPopup }: IconButtonProps) {
  return (
    <button
      type="button"
      className={active ? styles.buttonOn : styles.button}
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      title={label}
      aria-pressed={hasPopup ? undefined : active}
      aria-haspopup={hasPopup ? 'dialog' : undefined}
    >
      {children}
      {badge ? <span className={styles.badge} aria-hidden="true">{badge}</span> : null}
    </button>
  )
}

export function NearbyIconButton({ active, locating, onClick }: { active: boolean; locating: boolean; onClick: () => void }) {
  return (
    <IconButton label={locating ? 'Buscando tu ubicación…' : 'Cerca de mí'} active={active} disabled={locating} onClick={onClick}>
      {locating
        ? <Loader2 size={19} className={styles.spin} aria-hidden="true" />
        : <MapPin size={19} className={styles.pin} aria-hidden="true" />}
    </IconButton>
  )
}

export function FavoritesIconButton({ active, onClick }: { active: boolean; onClick: () => void }) {
  return (
    <IconButton label="Solo favoritos" active={active} onClick={onClick}>
      <Heart size={19} fill="currentColor" aria-hidden="true" />
    </IconButton>
  )
}

export function FiltersIconButton({ count, onClick }: { count: number; onClick: () => void }) {
  return (
    <IconButton label={count > 0 ? `Filtros, ${count} ${count === 1 ? 'puesto' : 'puestos'}` : 'Filtros'} active={count > 0} badge={count} onClick={onClick} hasPopup>
      <SlidersHorizontal size={19} aria-hidden="true" />
    </IconButton>
  )
}

/** «Comer ahora»: mesa libre para ya mismo. */
export function EatNowIconLink() {
  return (
    <Link to="/ahora" className={styles.eatNow} aria-label="Comer ahora: mesa para ya, cerca de ti" title="Comer ahora">
      <UtensilsCrossed size={19} aria-hidden="true" />
    </Link>
  )
}
