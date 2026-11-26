import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Check, Gift, Lock, Sparkles } from 'lucide-react'
import frameStyles from '../../../components/cardFrames.module.css'
import {
  CARD_FRAMES,
  FRAME_RARITY_LABEL,
  FRAME_RARITY_ORDER,
  frameRarity,
  type CardFrameDef,
  type CardFrameId,
} from '../../../data/cardFrames'
import { cardFrameArt } from '../../../data/cardFrameArt'
import type { FrameGoalView, FrameStatusView } from '../../../services/companyGamification'
import { CLOUDINARY_DISPLAY, optimizeCloudinaryUrl } from '../../../utils/cloudinaryUrl'
import styles from './FrameCollection.module.css'

type Status = FrameStatusView['status'] | 'auto'
type Filter = 'all' | 'mine' | 'claim' | 'locked'

const FILTERS: Array<{ id: Filter; label: string }> = [
  { id: 'all', label: 'Todos' },
  { id: 'mine', label: 'Míos' },
  { id: 'claim', label: 'Por reclamar' },
  { id: 'locked', label: 'Por conseguir' },
]

/** Progreso del reto de un marco: «7 / 10 reseñas de 5★» con su barra. */
function GoalBars({ goals }: { goals: FrameGoalView[] }) {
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

/**
 * Colección de marcos como en los juegos: a la izquierda el probador con el
 * marco elegido en grande y su botón; a la derecha el inventario por rareza.
 */
export default function FrameCollection({
  photo,
  current,
  statusOf,
  statusById,
  saving,
  justClaimed,
  error,
  hasCustomFrame,
  onClaim,
  onWear,
  renderPreview,
}: {
  photo: string | null
  current: CardFrameId
  statusOf: (id: string) => Status
  statusById: Map<string, FrameStatusView>
  saving: string | null
  justClaimed: string | null
  error: string | null
  hasCustomFrame: boolean
  onClaim: (id: string) => void
  onWear: (id: string | null) => void
  renderPreview: (frame: CardFrameId) => ReactNode
}) {
  const [filter, setFilter] = useState<Filter>('all')
  const [selected, setSelected] = useState<CardFrameDef['id']>(
    current !== 'none' ? current : CARD_FRAMES[0].id,
  )
  useEffect(() => {
    if (justClaimed) setSelected(justClaimed as CardFrameDef['id'])
  }, [justClaimed])

  // En móvil el probador va encima de la rejilla: al elegir un marco, se sube a verlo.
  const stageRef = useRef<HTMLElement>(null)
  const pick = (id: CardFrameDef['id']) => {
    setSelected(id)
    if (typeof window === 'undefined' || window.innerWidth > 560) return
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    stageRef.current?.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' })
  }

  const owned = CARD_FRAMES.filter((frame) => statusOf(frame.id) === 'owned')
  const claimable = CARD_FRAMES.filter((frame) => statusOf(frame.id) === 'claimable')
  const total = CARD_FRAMES.length
  const percent = Math.round((owned.length / total) * 100)

  // Equipado primero; luego por reclamar, los tuyos y los que faltan; dentro, de legendaria a común.
  const ordered = useMemo(() => {
    const rank = (id: string) => (id === current ? 0 : statusOf(id) === 'claimable' ? 1 : statusOf(id) === 'owned' ? 2 : 3)
    return CARD_FRAMES
      .map((frame, index) => ({ frame, index }))
      .sort((a, b) =>
        rank(a.frame.id) - rank(b.frame.id)
        || FRAME_RARITY_ORDER.indexOf(frameRarity(a.frame.id)) - FRAME_RARITY_ORDER.indexOf(frameRarity(b.frame.id))
        || a.index - b.index)
      .map((item) => item.frame)
  }, [current, statusOf])

  const visible = ordered.filter((frame) => {
    const status = statusOf(frame.id)
    if (filter === 'mine') return status === 'owned'
    if (filter === 'claim') return status === 'claimable'
    if (filter === 'locked') return status !== 'owned' && status !== 'claimable'
    return true
  })
  const counts: Record<Filter, number> = {
    all: total,
    mine: owned.length,
    claim: claimable.length,
    locked: total - owned.length - claimable.length,
  }

  const def = CARD_FRAMES.find((frame) => frame.id === selected) ?? CARD_FRAMES[0]
  const status = statusOf(def.id)
  const view = statusById.get(def.id)
  const rarity = frameRarity(def.id)
  const equipped = def.id === current
  const outOfSeason = Boolean(def.when) && view?.inSeason === false

  return (
    <section className={styles.collection}>
      <header className={styles.head}>
        <div>
          <span className={styles.kicker}>Colección de marcos</span>
          <h3>Tus marcos</h3>
        </div>
        <div className={styles.meter} aria-label={`Tienes ${owned.length} de ${total} marcos`}>
          <span className={styles.meterText}>
            <Sparkles size={14} aria-hidden="true" /> <b>{owned.length}</b> / {total}
          </span>
          <span className={styles.meterBar} aria-hidden="true">
            <span style={{ transform: `scaleX(${percent / 100})` }} />
          </span>
        </div>
      </header>

      {claimable.length > 0 ? (
        <button type="button" className={styles.claimBanner} onClick={() => { setFilter('claim'); setSelected(claimable[0].id) }}>
          <Gift size={18} aria-hidden="true" />
          <span>
            <strong>{claimable.length === 1 ? '¡Tienes 1 marco por reclamar!' : `¡Tienes ${claimable.length} marcos por reclamar!`}</strong>
            {claimable.map((frame) => frame.name).join(' · ')}
          </span>
        </button>
      ) : null}
      {error ? <p className={styles.error} role="alert">{error}</p> : null}

      <div className={styles.layout}>
        {/* Probador: el marco elegido en grande. */}
        <aside ref={stageRef} className={`${styles.stage} ${styles[`rarity_${rarity}`]}`} aria-live="polite">
          <div className={styles.stageGlow} aria-hidden="true" />
          <div className={`${styles.stagePreview} ${status === 'owned' || status === 'claimable' ? '' : styles.stageLocked}`}>
            {renderPreview(def.id)}
          </div>
          <div className={styles.stageInfo}>
            <span className={styles.rarityChip}>{FRAME_RARITY_LABEL[rarity]}</span>
            <h4>{def.name}</h4>
            <p className={styles.unlock}>
              {status === 'claimable'
                ? view?.source === 'gift' ? (view.note ?? 'Un regalo de Adelia') : '¡Reto conseguido! Reclámalo y es tuyo.'
                : status === 'owned' && view?.source === 'gift'
                  ? (view.note ?? 'Regalo de Adelia')
                  : def.unlock}
            </p>
            {def.when ? (
              <p className={styles.when}>
                {status === 'owned'
                  ? `Se luce en tu tarjeta: ${def.when.toLowerCase()}`
                  : outOfSeason ? `Disponible: ${def.when.toLowerCase()}` : `¡Ahora! ${def.when}`}
              </p>
            ) : null}
            {status !== 'owned' && status !== 'claimable' && view && !outOfSeason && view.goals.some((goal) => goal.target > 1) ? (
              <GoalBars goals={view.goals} />
            ) : null}
            <div className={styles.actions}>
              {status === 'claimable' ? (
                <button type="button" className={styles.primary} disabled={saving !== null} onClick={() => onClaim(def.id)}>
                  <Gift size={16} aria-hidden="true" />
                  {saving === `claim:${def.id}` ? 'Reclamando…' : 'Reclamar'}
                </button>
              ) : status === 'owned' ? (
                equipped ? (
                  <span className={styles.equipped}><Check size={16} aria-hidden="true" /> Equipado</span>
                ) : (
                  <button type="button" className={styles.primary} disabled={saving !== null} onClick={() => onWear(def.id)}>
                    {saving === def.id ? 'Equipando…' : 'Equipar marco'}
                  </button>
                )
              ) : (
                <span className={styles.lockedNote}><Lock size={14} aria-hidden="true" /> {view?.giftOnly ? 'Solo de regalo' : 'Por conseguir'}</span>
              )}
              {equipped && hasCustomFrame ? (
                <button type="button" className={styles.ghost} disabled={saving !== null} onClick={() => onWear(null)}>
                  Quitar (automático)
                </button>
              ) : null}
            </div>
          </div>
        </aside>

        {/* Inventario. */}
        <div className={styles.inventory}>
          <div className={styles.filters} role="tablist" aria-label="Filtrar marcos">
            {FILTERS.map((item) => (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={filter === item.id}
                className={filter === item.id ? styles.filterOn : styles.filter}
                onClick={() => setFilter(item.id)}
              >
                {item.label} <span>{counts[item.id]}</span>
              </button>
            ))}
          </div>
          {visible.length === 0 ? (
            <p className={styles.empty}>
              {filter === 'claim' ? 'No tienes marcos por reclamar ahora mismo.' : filter === 'locked' ? '¡Los tienes todos!' : 'Aún no tienes marcos.'}
            </p>
          ) : (
            <ul className={styles.grid}>
              {visible.map((frame) => {
                const tileStatus = statusOf(frame.id)
                const locked = tileStatus !== 'owned' && tileStatus !== 'claimable'
                const tileRarity = frameRarity(frame.id)
                return (
                  <li key={frame.id}>
                    <button
                      type="button"
                      className={[
                        styles.tile,
                        styles[`rarity_${tileRarity}`],
                        frame.id === selected ? styles.tileSelected : '',
                        locked ? styles.tileLocked : '',
                        justClaimed === frame.id ? styles.tilePop : '',
                      ].filter(Boolean).join(' ')}
                      aria-pressed={frame.id === selected}
                      aria-label={`${frame.name}, ${FRAME_RARITY_LABEL[tileRarity].toLowerCase()}${frame.id === current ? ', equipado' : tileStatus === 'claimable' ? ', por reclamar' : locked ? ', por conseguir' : ''}`}
                      onClick={() => pick(frame.id)}
                    >
                      <TileArt frame={frame.id} photo={photo} />
                      {frame.id === current ? (
                        <span className={styles.badgeEquipped} aria-hidden="true"><Check size={12} /></span>
                      ) : null}
                      {tileStatus === 'claimable' ? <span className={styles.badgeNew} aria-hidden="true">¡Nuevo!</span> : null}
                      {locked ? <span className={styles.badgeLock} aria-hidden="true"><Lock size={12} /></span> : null}
                      <span className={styles.tileName}>{frame.name}</span>
                    </button>
                  </li>
                )
              })}
            </ul>
          )}
        </div>
      </div>
    </section>
  )
}
