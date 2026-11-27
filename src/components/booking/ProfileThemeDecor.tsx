import type { CSSProperties } from 'react'
import { CalendarCheck } from 'lucide-react'
import { cornerFit, type ProfileTheme } from '../../data/profileThemes'
import styles from './ProfileThemeDecor.module.css'

/** Colores del tema como variables CSS para la ficha. */
export function profileThemeVars(theme: ProfileTheme): CSSProperties {
  const p = theme.palette
  return {
    '--pt-page': p.page,
    '--pt-deep': p.deep,
    '--pt-surface': p.surface,
    '--pt-ink': p.ink,
    '--pt-muted': p.muted,
    '--pt-accent': p.accent,
    '--pt-accent-strong': p.accentStrong,
    '--pt-metal': p.metal,
    '--pt-metal-soft': p.metalSoft,
    '--pt-divider': `url("${theme.art.divider}")`,
  } as CSSProperties
}

/** Adornos sobre la foto de la ficha: esquinas arriba y la pieza protagonista abajo a la derecha. */
export function ThemeHeroDecor({ theme }: { theme: ProfileTheme }) {
  return (
    <div className={styles.heroDecor} aria-hidden="true">
      <img src={theme.art.corner} alt="" className={styles.cornerLeft} decoding="async" />
      <img src={theme.art.corner} alt="" className={styles.cornerRight} decoding="async" />
      <img src={theme.art.feature} alt="" className={styles.feature} decoding="async" />
      <span className={styles.heroRule} />
    </div>
  )
}

/** Cierre de la ficha: la escena del tema con la llamada a reservar. */
export function ThemeSceneCta({
  theme,
  canReserve,
  onReserve,
}: {
  theme: ProfileTheme
  canReserve: boolean
  onReserve: () => void
}) {
  return (
    <section
      className={styles.scene}
      aria-label="Reserva tu mesa"
      style={{ '--fit-x': cornerFit(theme).x, '--fit-y': cornerFit(theme).y } as CSSProperties}
    >
      <img src={theme.art.scene} alt="" className={styles.sceneImage} decoding="async" />
      {/* El canto de la esquina cae justo encima del borde dorado (sin recortarse). */}
      <img src={theme.art.corner} alt="" className={styles.sceneCorner} aria-hidden="true" />
      <div className={styles.sceneCard}>
        <span className={styles.sceneIcon} aria-hidden="true">
          <CalendarCheck size={22} />
        </span>
        <div className={styles.sceneText}>
          <strong>{canReserve ? 'Reserva tu mesa' : 'Ven a conocernos'}</strong>
          <span>{canReserve ? 'Elige día y hora en un momento.' : 'Mira la carta y las promos antes de venir.'}</span>
        </div>
        {canReserve ? (
          <button type="button" className={styles.sceneButton} onClick={onReserve}>
            Reservar mesa
          </button>
        ) : null}
      </div>
    </section>
  )
}
