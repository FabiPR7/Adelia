import { useState } from 'react'
import { CalendarHeart, Gift, Search, Sparkles, Trophy, UtensilsCrossed } from 'lucide-react'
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
  type FrameStatusView,
  type LeagueRow,
} from '../../../services/companyGamification'
import { friendlyErrorMessage } from '../../../utils/friendlyError'
import { CLOUDINARY_DISPLAY, optimizeCloudinaryUrl } from '../../../utils/cloudinaryUrl'
import { CHAMPION_MIN_RESTAURANTS_LABEL } from './arenaUtils'
import FrameCollection from './FrameCollection'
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

/**
 * Juego limpio: qué cuenta para premios y cuánto de lo suyo ha contado. Así el
 * local entiende por qué algunas reservas no suman (y que no merece la pena inflarlas).
 */
function FairPlay({ trust }: { trust: CompanyLeagueView['trust'] }) {
  const excluded = trust?.excluded ?? {}
  const waiting = excluded.untrusted ?? 0
  const capped = (excluded.perDay ?? 0) + (excluded.perMonth ?? 0) + (excluded.guestCap ?? 0) + (excluded.panelCap ?? 0)
  const owner = excluded.owner ?? 0
  return (
    <section className={styles.block}>
      <header className={styles.blockHead}>
        <span className={styles.kicker}>Juego limpio</span>
        <h3>Qué cuenta para tus premios</h3>
        <p>
          Trofeos, marcos, liga y nivel cuentan solo clientes de verdad que vinieron a tu local. Así todos compiten igual.
        </p>
      </header>
      <ul className={styles.fairList}>
        <li>✅ Cuentan las reservas a las que el cliente vino (marcadas «asistió» después de la hora).</li>
        <li>👤 De una misma persona: como mucho 1 visita al día y 4 al mes en tu local.</li>
        <li>📞 Las reservas por teléfono o metidas a mano también cuentan, con un tope frente a las de clientes de Adelia.</li>
        <li>🆕 Las cuentas recién creadas cuentan en cuanto tienen unos días y el correo verificado.</li>
        <li>🚫 Nunca cuentan las reservas a tu nombre o con tu correo o teléfono, ni reseñas o premios del propio dueño.</li>
        <li>📱 Escaneos de QR y visitas a tu ficha: 1 por móvil al día.</li>
        <li>⚠️ Si detectamos trampas, tu Compite se pausa y puedes perder los premios conseguidos así.</li>
      </ul>
      {trust ? (
        <p className={styles.fairStats}>
          <strong>{trust.counted}</strong> asistencias cuentan para tus premios
          {waiting > 0 ? ` · ${waiting} en espera (cuentas nuevas)` : ''}
          {capped > 0 ? ` · ${capped} por encima de los topes` : ''}
          {owner > 0 ? ` · ${owner} tuyas (no cuentan)` : ''}.
        </p>
      ) : null}
    </section>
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
  const showcase = resolveShowcase(data.showcase, showcaseCandidates(data.achievements ?? [], data.trophies))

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
                <img key={item.key} className={styles.heroTrophy} src={item.art} alt={item.name} title={item.name} width={44} height={44} loading="lazy" />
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

      <FrameCollection
        photo={photo}
        current={current}
        statusOf={statusOf}
        statusById={statusById}
        saving={saving}
        justClaimed={justClaimed}
        error={frameError}
        hasCustomFrame={Boolean(data.cardFrame)}
        onClaim={(id) => void claimFrame(id)}
        onWear={(id) => void chooseFrame(id)}
        renderPreview={(frame) => <CardPreview name={name} photoUrl={photo} frame={frame} />}
      />

      <FairPlay trust={data.trust ?? null} />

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
