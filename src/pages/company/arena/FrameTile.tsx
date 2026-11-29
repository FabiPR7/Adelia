import frameStyles from '../../../components/cardFrames.module.css'
import type { CardFrameId } from '../../../data/cardFrames'
import { cardFrameArt } from '../../../data/cardFrameArt'
import type { FrameGoalView } from '../../../services/companyGamification'
import { CLOUDINARY_DISPLAY, optimizeCloudinaryUrl } from '../../../utils/cloudinaryUrl'
import styles from './FrameTile.module.css'

/** Progreso del reto de un marco: «7 / 10 reseñas de 5★» con su barra. */
export function GoalBars({ goals }: { goals: FrameGoalView[] }) {
  const show = (goal: FrameGoalView, value: number) =>
    goal.stars
      ? `${(value / 10).toLocaleString('es-ES', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}★`
      : String(value)
  return (
    <ul className={styles.goals}>
      {goals.map((goal) => {
        const value = Math.min(goal.value, goal.target)
        return (
          <li key={goal.label}>
            <span className={styles.goalText}>
              <b>{show(goal, value)} / {show(goal, goal.target)}</b> {goal.label.toLowerCase()}
            </span>
            <span className={styles.goalBar} aria-hidden="true">
              <span style={{ transform: `scaleX(${goal.target > 0 ? value / goal.target : 0})` }} />
            </span>
          </li>
        )
      })}
    </ul>
  )
}

/** Tamaño de la foto en la casilla (% del lado) y su altura: un poco abajo, porque los adornos suelen ir arriba. */
const TILE_PHOTO = 60
const TILE_PHOTO_TOP = 23

/** Miniatura de la casilla: el marco con la foto del local dentro. */
export function TileArt({ frame, photo }: { frame: CardFrameId; photo: string | null }) {
  const art = cardFrameArt(frame)
  const src = photo ? optimizeCloudinaryUrl(photo, CLOUDINARY_DISPLAY.photoThumb) : null
  // La foto mide lo mismo en todas las casillas (como la tarjeta real) y el
  // marco se coloca alrededor según su hueco: así todos cuadran igual.
  const photoBox = { left: 50 - TILE_PHOTO / 2, top: TILE_PHOTO_TOP, width: TILE_PHOTO, height: TILE_PHOTO }
  const photoEl = (
    <span
      className={styles.tilePhoto}
      style={{ left: `${photoBox.left}%`, top: `${photoBox.top}%`, width: `${photoBox.width}%`, height: `${photoBox.height}%` }}
    >
      {src ? <img src={src} alt="" loading="lazy" /> : null}
    </span>
  )
  if (art) {
    const { left, top, right, bottom } = art.window
    const frameWidth = TILE_PHOTO / (right - left)
    const frameHeight = TILE_PHOTO / (bottom - top)
    return (
      <span className={styles.tileArt}>
        {photoEl}
        <img
          className={styles.tileFrame}
          src={art.src}
          alt=""
          loading="lazy"
          style={{
            left: `${photoBox.left - left * frameWidth}%`,
            top: `${photoBox.top - top * frameHeight}%`,
            width: `${frameWidth}%`,
            height: `${frameHeight}%`,
          }}
        />
      </span>
    )
  }
  // Marcos dibujados con CSS (bronce, plata, oro, diamante): el borde va en la propia foto.
  return (
    <span className={styles.tileArt}>
      <span
        className={`${styles.tileCss} ${frameStyles.frame} ${frameStyles[`frame_${frame}`]}`}
        style={{ left: `${photoBox.left}%`, top: `${photoBox.top}%`, width: `${photoBox.width}%`, height: `${photoBox.height}%` }}
      >
        {src ? <img src={src} alt="" loading="lazy" /> : null}
      </span>
    </span>
  )
}
