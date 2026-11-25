import { useState } from 'react'
import { CalendarHeart, Check, Gift, Lock, Search, Sparkles, Trophy, UtensilsCrossed } from 'lucide-react'
import BadgeMedal from '../../../components/BadgeMedal'
import FrameOrnaments from '../../../components/FrameOrnaments'
import frameStyles from '../../../components/cardFrames.module.css'
import { useAuth } from '../../../context/AuthContext'
import { useCompanyDemo } from '../../../context/CompanyDemoContext'
import { CARD_FRAMES, cardFrameFor, cardFrameName, frameHasOrnaments, type CardFrameId } from '../../../data/cardFrames'
import { cardFrameArt, frameArtOverhang, frameStandsOut } from '../../../data/cardFrameArt'
import { resolveShowcase, showcaseCandidates } from '../../../data/showcase'
import {
  claimCompanyCardFrame,
  saveCompanyCardFrame,
  type CompanyLeagueView,
  type FrameGoalView,
  type FrameStatusView,
  type LeagueRow,
} from '../../../services/companyGamification'
import { friendlyErrorMessage } from '../../../utils/friendlyError'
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
      <span className={styles.cardName}>{name}</span>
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

/** Progreso del reto de un marco: «7 / 10 reseñas de 5★» con su barra. */
function FrameGoals({ goals }: { goals: FrameGoalView[] }) {
  const show = (goal: FrameGoalView, value: number) =>
    goal.stars
      ? `${(value / 10).toLocaleString('es-ES', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}★`
      : String(value)
  return (
    <ul className={styles.frameGoals}>
      {goals.map((goal) => {
        const value = Math.min(goal.value, goal.target)
        return (
          <li key={goal.label}>
            <span className={styles.frameGoalText}>
              <b>{show(goal, value)} / {show(goal, goal.target)}</b> {goal.label.toLowerCase()}
            </span>
            <span className={styles.frameGoalBar} aria-hidden="true">
              <span style={{ transform: `scaleX(${goal.target > 0 ? value / goal.target : 0})` }} />
            </span>
          </li>
        )
      })}
    </ul>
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
export function ArenaRewards({
  data,
  onOpenShowcase,
  onFrameChange,
}: {
  data: CompanyLeagueView
  onOpenShowcase: () => void
  onFrameChange: (frame: string | null) => void
}) {
  const { company } = useAuth()
  const demo = useCompanyDemo()
  const [saving, setSaving] = useState<string | null>(null)
  const [frameError, setFrameError] = useState<string | null>(null)
  const name = company?.name ?? 'Tu restaurante'
  const photo = company?.photos?.[0] ?? company?.logoUrl ?? null
  const level = data.level.level
  // Reclamados en esta visita (sin esperar a recargar la liga).
  const [claimedNow, setClaimedNow] = useState<ReadonlySet<string>>(new Set())
  const [justClaimed, setJustClaimed] = useState<string | null>(null)
  const unlocked = new Set([...(data.unlockedFrames ?? []), ...claimedNow])
  const statusById = new Map((data.frames ?? []).map((frame) => [frame.id, frame]))
  const statusOf = (id: string): FrameStatusView['status'] | 'auto' => {
    if (claimedNow.has(id)) return 'owned'
    const view = statusById.get(id)
    if (view) return view.status
    // Los de nivel y el de campeón no se coleccionan: se tienen o no.
    return unlocked.has(id) ? 'owned' : 'auto'
  }
  const current = cardFrameFor({ prestigeLevel: level, leagueChampion: data.champion, cardFrame: data.cardFrame })
  const unlockedCount = CARD_FRAMES.filter((frame) => unlocked.has(frame.id)).length
  const claimable = CARD_FRAMES.filter((frame) => statusOf(frame.id) === 'claimable')
  // Todos seguidos: el puesto primero, luego por reclamar, los tuyos y al final los que faltan.
  const rank = (id: string) =>
    id === current ? 0 : statusOf(id) === 'claimable' ? 1 : statusOf(id) === 'owned' ? 2 : 3
  const orderedFrames = CARD_FRAMES
    .map((frame, index) => ({ frame, index }))
    .sort((a, b) => rank(a.frame.id) - rank(b.frame.id) || a.index - b.index)
    .map((item) => item.frame)

  // Reclamar un marco ganado o regalado.
  const claimFrame = async (frameId: string) => {
    setFrameError(null)
    setSaving(`claim:${frameId}`)
    try {
      if (!demo) await claimCompanyCardFrame(frameId)
      setClaimedNow((prev) => new Set([...prev, frameId]))
      setJustClaimed(frameId)
    } catch (error) {
      setFrameError(friendlyErrorMessage(error, 'No se pudo reclamar el marco. Inténtalo de nuevo.'))
    } finally {
      setSaving(null)
    }
  }

  // Ponerse un marco (o volver al automático con null).
  const chooseFrame = async (frameId: string | null) => {
    setFrameError(null)
    if (demo) {
      onFrameChange(frameId)
      return
    }
    setSaving(frameId ?? 'auto')
    try {
      onFrameChange(await saveCompanyCardFrame(frameId))
    } catch (error) {
      setFrameError(friendlyErrorMessage(error, 'No se pudo cambiar el marco. Inténtalo de nuevo.'))
    } finally {
      setSaving(null)
    }
  }
  // La vitrina tal como sale en la ficha (lo elegido o, si no hay nada elegido, lo mejor).
  const showcase = resolveShowcase(data.showcase, showcaseCandidates(data.badges ?? [], data.trophies))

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
          <p className={styles.next}>
            <Sparkles size={15} aria-hidden="true" /> Tienes <strong>{unlockedCount} de {CARD_FRAMES.length}</strong> marcos.
            Elige abajo cuál llevas puesto.
          </p>
          {showcase.length > 0 ? (
            <div className={styles.heroBadges}>
              {showcase.map((item) => (
                <BadgeMedal key={item.key} id={item.medal} tier={item.tier} size={40} label={item.name} />
              ))}
              <button type="button" className={styles.linkButton} onClick={onOpenShowcase}>
                Cambiar tu vitrina
              </button>
            </div>
          ) : (
            <button type="button" className={styles.linkButton} onClick={onOpenShowcase}>
              Elige qué luces en tu vitrina (hasta 5)
            </button>
          )}
        </div>
      </section>

      <section className={styles.block}>
        <header className={styles.blockHead}>
          <span className={styles.kicker}>Marcos de tarjeta</span>
          <h3>Tu colección de marcos</h3>
          <p>
            Cada marco se gana con su reto y algunos te los regalamos. Cuando consigues uno, te avisamos: lo reclamas y
            ya puedes lucirlo en tu tarjeta de Explorar, en el mapa y en tu ficha.
          </p>
        </header>
        {claimable.length > 0 ? (
          <div className={styles.claimBanner} role="status">
            <Gift size={18} aria-hidden="true" />
            <span>
              <strong>
                {claimable.length === 1 ? 'Tienes 1 marco por reclamar' : `Tienes ${claimable.length} marcos por reclamar`}
              </strong>
              {claimable.map((frame) => frame.name).join(' · ')}
            </span>
          </div>
        ) : null}
        {frameError ? <p className={styles.frameError} role="alert">{frameError}</p> : null}
        <div className={styles.frames}>
          {orderedFrames.map((frame) => {
            const status = statusOf(frame.id)
            const view = statusById.get(frame.id)
            const owned = status === 'owned'
            const wearing = frame.id === current
            const outOfSeason = Boolean(frame.when) && view?.inSeason === false
            return (
              <div
                key={frame.id}
                className={[
                  styles.frameItem,
                  owned || status === 'claimable' ? '' : styles.frameLocked,
                  status === 'claimable' ? styles.frameClaimable : '',
                  justClaimed === frame.id ? styles.frameJustClaimed : '',
                  wearing ? styles.frameWearing : '',
                ].filter(Boolean).join(' ')}
              >
                <CardPreview name={name} photoUrl={photo} frame={frame.id} size="sm" />
                <strong>{frame.name}</strong>
                {status === 'claimable' ? (
                  <>
                    <span>{view?.source === 'gift' ? (view.note ?? 'Un regalo de Adelia') : '¡Reto conseguido!'}</span>
                    <button
                      type="button"
                      className={styles.claimButton}
                      disabled={saving !== null}
                      onClick={() => void claimFrame(frame.id)}
                    >
                      <Gift size={14} aria-hidden="true" />
                      {saving === `claim:${frame.id}` ? 'Reclamando…' : 'Reclamar'}
                    </button>
                  </>
                ) : owned ? (
                  <>
                    <span>
                      {justClaimed === frame.id
                        ? '¡Ya es tuyo!'
                        : view?.source === 'gift' ? (view.note ?? 'Regalo de Adelia') : frame.unlock}
                    </span>
                    {outOfSeason ? <span className={styles.frameWhen}>Se luce: {frame.when?.toLowerCase()}</span> : null}
                    {wearing ? (
                      <span className={styles.wearingTag}><Check size={13} aria-hidden="true" /> Puesto</span>
                    ) : (
                      <button
                        type="button"
                        className={styles.wearButton}
                        disabled={saving !== null}
                        onClick={() => void chooseFrame(frame.id)}
                      >
                        {saving === frame.id ? 'Poniendo…' : 'Ponérmelo'}
                      </button>
                    )}
                  </>
                ) : (
                  <>
                    <span>{frame.unlock}</span>
                    {frame.when ? (
                      <span className={styles.frameWhen}>
                        {outOfSeason ? `Disponible: ${frame.when.toLowerCase()}` : `¡Ahora! ${frame.when}`}
                      </span>
                    ) : null}
                    {view && !outOfSeason && view.goals.some((goal) => goal.target > 1) ? (
                      <FrameGoals goals={view.goals} />
                    ) : null}
                    <span className={styles.stateOff}>
                      <Lock size={12} aria-hidden="true" /> {view?.giftOnly ? 'Solo de regalo' : 'Por conseguir'}
                    </span>
                  </>
                )}
              </div>
            )
          })}
        </div>
        {data.cardFrame ? (
          <button type="button" className={styles.linkButton} disabled={saving !== null} onClick={() => void chooseFrame(null)}>
            Volver al marco automático (nivel o campeón)
          </button>
        ) : null}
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
