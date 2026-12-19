import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { Check, Gift, Lock, Plus, Sparkles, Trophy, X } from 'lucide-react'
import { useAuth } from '../../../context/AuthContext'
import { useCompanyDemo } from '../../../context/CompanyDemoContext'
import {
  CARD_FRAMES,
  FRAME_RARITY_LABEL,
  FRAME_RARITY_ORDER,
  cardFrameFor,
  frameRarity,
  type CardFrameDef,
  type CardFrameId,
} from '../../../data/cardFrames'
import { ACHIEVEMENTS, ACHIEVEMENT_RARITY_LABEL, achievementArt, type AchievementRarity } from '../../../data/achievements'
import { SHOWCASE_MAX, cleanShowcaseKeys, resolveShowcase, showcaseCandidates, type ShowcaseItem } from '../../../data/showcase'
import { cornerFit, profileThemeForFrame, type ProfileTheme } from '../../../data/profileThemes'
import { profileThemeVars } from '../../../components/booking/ProfileThemeDecor'
import {
  claimCompanyCardFrame,
  saveCompanyCardFrame,
  saveCompanyShowcase,
  type CompanyLeagueView,
  type FrameStatusView,
} from '../../../services/companyGamification'
import { friendlyErrorMessage } from '../../../utils/friendlyError'
import { formatNumber } from '../../../utils/formatNumber'
import { CLOUDINARY_DISPLAY, optimizeCloudinaryUrl } from '../../../utils/cloudinaryUrl'
import { CardPreview } from './ArenaRewards'
import { GoalBars, TileArt } from './FrameTile'
import styles from './CompetitorProfile.module.css'

type FrameStatus = FrameStatusView['status'] | 'auto'

interface TrophyItem {
  key: string | null
  id: string
  art: string
  name: string
  detail: string
  rarity: AchievementRarity
  earned: boolean
  value: number
  target: number
}

const RARITY_ORDER: AchievementRarity[] = ['legendary', 'epic', 'rare', 'common']

/** Pantallas estrechas: tarjetas más pequeñas arriba para que quepan las dos. */
function useNarrow(): boolean {
  const query = '(max-width: 640px)'
  const [narrow, setNarrow] = useState(() => typeof window !== 'undefined' && window.matchMedia(query).matches)
  useEffect(() => {
    const media = window.matchMedia(query)
    const update = () => setNarrow(media.matches)
    media.addEventListener('change', update)
    return () => media.removeEventListener('change', update)
  }, [])
  return narrow
}

/** La ficha en pequeño: foto con los adornos del tema, botón de reservar y vitrina. */
function FichaPreview({
  name,
  photo,
  theme,
  items,
  slot,
}: {
  name: string
  photo: string | null
  theme: ProfileTheme | null
  items: Array<ShowcaseItem | null>
  slot: number
}) {
  const src = photo ? optimizeCloudinaryUrl(photo, CLOUDINARY_DISPLAY.photoPreview) : null
  return (
    <div
      className={`${styles.ficha} ${theme ? styles.fichaThemed : ''}`}
      style={theme ? ({ ...profileThemeVars(theme), '--fit-x': cornerFit(theme).x, '--fit-y': cornerFit(theme).y } as CSSProperties) : undefined}
    >
      <div className={styles.fichaHero}>
        {src ? <img src={src} alt="" className={styles.fichaPhoto} /> : null}
        <span className={styles.fichaShade} aria-hidden="true" />
        {theme ? <img src={theme.art.feature} alt="" className={styles.fichaFeature} aria-hidden="true" /> : null}
        <span className={styles.fichaName}>{name}</span>
      </div>
      {/* Las esquinas van encima del borde, como piezas del propio marco (sin recortar). */}
      {theme ? (
        <>
          <img src={theme.art.corner} alt="" className={styles.fichaCornerL} aria-hidden="true" />
          <img src={theme.art.corner} alt="" className={styles.fichaCornerR} aria-hidden="true" />
        </>
      ) : null}
      <div className={styles.fichaBody}>
        <span className={styles.fichaButton}>Reservar mesa</span>
        <span className={styles.fichaKicker}>Su vitrina</span>
        <ol className={styles.fichaShelf}>
          {items.map((item, index) => (
            <li key={index} className={index === slot ? styles.fichaSlotOn : undefined}>
              {item ? <img src={item.art} alt={item.name} /> : <span aria-hidden="true">{index + 1}</span>}
            </li>
          ))}
        </ol>
      </div>
    </div>
  )
}

/**
 * «Perfil competidor»: arriba, fijo, cómo te ven (tu tarjeta de Explorar y tu
 * ficha). Debajo, deslizables para elegir marco y trofeos de la vitrina, cada
 * uno con su botón de equipar.
 */
export default function CompetitorProfile({
  data,
  onFrameChange,
  onShowcaseChange,
}: {
  data: CompanyLeagueView
  onFrameChange: (frame: string | null) => void
  onShowcaseChange: (showcase: string[]) => void
}) {
  const { company } = useAuth()
  const demo = useCompanyDemo()
  const narrow = useNarrow()
  const name = company?.name ?? 'Tu restaurante'
  // La foto marcada como principal (★) en «Perfil», no siempre la primera.
  const photo = company?.photos?.[company.mainPhotoIndex ?? 0] ?? company?.photos?.[0] ?? company?.logoUrl ?? null

  /* ---------- Marcos ---------- */
  const [claimedNow, setClaimedNow] = useState<ReadonlySet<string>>(new Set())
  const [saving, setSaving] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const unlocked = new Set([...(data.unlockedFrames ?? []), ...claimedNow])
  const statusById = useMemo(() => new Map((data.frames ?? []).map((frame) => [frame.id, frame])), [data.frames])
  const statusOf = (id: string): FrameStatus => {
    if (claimedNow.has(id)) return 'owned'
    const view = statusById.get(id)
    if (view) return view.status
    return unlocked.has(id) ? 'owned' : 'auto'
  }
  const current = cardFrameFor({ prestigeLevel: data.level.level, leagueChampion: data.champion, cardFrame: data.cardFrame })
  const [selectedFrame, setSelectedFrame] = useState<CardFrameDef['id']>(current !== 'none' ? current : CARD_FRAMES[0].id)

  const frames = useMemo(() => {
    const rank = (id: string) => (id === current ? 0 : statusOf(id) === 'claimable' ? 1 : statusOf(id) === 'owned' ? 2 : 3)
    return CARD_FRAMES
      .map((frame, index) => ({ frame, index }))
      .sort((a, b) =>
        rank(a.frame.id) - rank(b.frame.id)
        || FRAME_RARITY_ORDER.indexOf(frameRarity(a.frame.id)) - FRAME_RARITY_ORDER.indexOf(frameRarity(b.frame.id))
        || a.index - b.index)
      .map((item) => item.frame)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [current, statusById, claimedNow])
  const ownedCount = CARD_FRAMES.filter((frame) => statusOf(frame.id) === 'owned').length

  const frameDef = CARD_FRAMES.find((frame) => frame.id === selectedFrame) ?? CARD_FRAMES[0]
  const frameStatus = statusOf(frameDef.id)
  const frameView = statusById.get(frameDef.id)
  const frameLocked = frameStatus !== 'owned' && frameStatus !== 'claimable'
  // De temporada: solo se luce en sus fechas (fuera de ellas la tarjeta lleva el automático).
  const outOfSeason = Boolean(frameDef.when) && frameView?.inSeason === false
  // Lleva un marco elegido (no el automático de su nivel): se puede quitar.
  const hasChosenFrame = Boolean(data.cardFrame)

  const claimFrame = async (id: string) => {
    setError(null)
    setSaving(`claim:${id}`)
    try {
      if (!demo) await claimCompanyCardFrame(id)
      setClaimedNow((prev) => new Set([...prev, id]))
    } catch (claimError) {
      setError(friendlyErrorMessage(claimError, 'No se pudo reclamar el marco. Inténtalo de nuevo.'))
    } finally {
      setSaving(null)
    }
  }
  const wearFrame = async (id: string | null) => {
    setError(null)
    if (demo) {
      onFrameChange(id)
      return
    }
    setSaving(id ?? 'auto')
    try {
      onFrameChange(await saveCompanyCardFrame(id))
    } catch (wearError) {
      setError(friendlyErrorMessage(wearError, 'No se pudo cambiar el marco. Inténtalo de nuevo.'))
    } finally {
      setSaving(null)
    }
  }

  /* ---------- Vitrina ---------- */
  const achievements = useMemo(() => data.achievements ?? [], [data.achievements])
  const candidates = useMemo(() => showcaseCandidates(achievements, data.trophies), [achievements, data.trophies])
  const chosenKeys = cleanShowcaseKeys(data.showcase, candidates)
  // Lo que se ve hoy en la ficha (si no eligió nada, lo mejor que tiene).
  const shown = chosenKeys.length > 0 ? chosenKeys : resolveShowcase(data.showcase, candidates).map((item) => item.key)
  const byKey = useMemo(() => new Map(candidates.map((item) => [item.key, item])), [candidates])
  const slots: Array<ShowcaseItem | null> = Array.from({ length: SHOWCASE_MAX }, (_, index) => byKey.get(shown[index] ?? '') ?? null)
  const [slot, setSlot] = useState(() => Math.min(shown.length, SHOWCASE_MAX - 1))
  const [selectedTrophy, setSelectedTrophy] = useState<string | null>(null)
  const [savingShowcase, setSavingShowcase] = useState(false)

  const trophies = useMemo<TrophyItem[]>(() => {
    const status = new Map(achievements.map((item) => [item.id, item]))
    const list: TrophyItem[] = []
    const leagueWon = candidates.filter((item) => item.kind === 'trophy')
    for (const item of leagueWon) {
      list.push({ key: item.key, id: item.key, art: item.art, name: item.name, detail: item.detail, rarity: item.rarity, earned: true, value: 1, target: 1 })
    }
    for (const def of ACHIEVEMENTS) {
      if (def.group === 'league') {
        const rank = Number(def.id.slice(-1))
        if (leagueWon.some((item) => item.art === achievementArt(`league_${rank}`))) continue
        list.push({ key: null, id: def.id, art: achievementArt(def.id), name: def.name, detail: def.unlock, rarity: def.rarity, earned: false, value: 0, target: 1 })
        continue
      }
      const state = status.get(def.id)
      const earned = state?.earned === true
      list.push({
        key: earned ? `ach:${def.id}` : null,
        id: def.id,
        art: achievementArt(def.id),
        name: def.name,
        detail: def.unlock,
        rarity: def.rarity,
        earned,
        value: state?.value ?? 0,
        target: state?.target ?? def.target ?? 1,
      })
    }
    return list.sort((a, b) =>
      Number(b.earned) - Number(a.earned) || RARITY_ORDER.indexOf(a.rarity) - RARITY_ORDER.indexOf(b.rarity))
  }, [achievements, candidates])

  const trophy = trophies.find((item) => item.id === selectedTrophy) ?? null
  // Vista previa: el trofeo elegido en el hueco marcado (aún sin guardar).
  const previewSlots = slots.slice()
  if (trophy?.earned && trophy.key) {
    const existing = byKey.get(trophy.key)
    if (existing) {
      const from = shown.indexOf(trophy.key)
      if (from >= 0 && from !== slot) previewSlots[from] = slots[slot]
      previewSlots[slot] = existing
    }
  }

  const saveShowcase = async (next: string[]) => {
    setError(null)
    const previous = chosenKeys
    onShowcaseChange(next)
    if (demo) return
    setSavingShowcase(true)
    try {
      onShowcaseChange(await saveCompanyShowcase(next))
    } catch (saveError) {
      onShowcaseChange(previous)
      setError(friendlyErrorMessage(saveError, 'No se pudo guardar la vitrina. Inténtalo de nuevo.'))
    } finally {
      setSavingShowcase(false)
    }
  }
  const keysOf = (list: Array<ShowcaseItem | null>) => list.filter((item): item is ShowcaseItem => Boolean(item)).map((item) => item.key)
  const equipTrophy = () => {
    if (!trophy?.key) return
    void saveShowcase(keysOf(previewSlots))
    setSelectedTrophy(null)
    // Siguiente hueco libre, para seguir llenando la vitrina.
    const nextEmpty = previewSlots.findIndex((item, index) => index > slot && !item)
    if (nextEmpty >= 0) setSlot(nextEmpty)
  }
  const removeSlot = () => {
    const next = slots.slice()
    next[slot] = null
    void saveShowcase(keysOf(next))
  }

  const inSlotAlready = Boolean(trophy?.key && slots[slot]?.key === trophy.key)

  // Al elegir un marco o trofeo, que se vea entero en su deslizable.
  const frameStrip = useRef<HTMLUListElement>(null)
  useEffect(() => {
    frameStrip.current?.querySelector('[aria-pressed="true"]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [selectedFrame])

  const previewFrame: CardFrameId = frameDef.id
  const theme = profileThemeForFrame(previewFrame)

  return (
    <div className={styles.page}>
      {/* Arriba, fijo: cómo te ven. */}
      <section className={styles.stage} aria-live="polite">
        <figure className={styles.view}>
          <figcaption>En Explorar y el mapa</figcaption>
          <div className={`${styles.cardWrap} ${frameLocked ? styles.lockedPreview : ''}`}>
            <CardPreview name={name} photoUrl={photo} frame={previewFrame} size={narrow ? 'sm' : 'md'} />
          </div>
        </figure>
        <figure className={styles.view}>
          <figcaption>Dentro de tu ficha</figcaption>
          <FichaPreview name={name} photo={photo} theme={theme} items={previewSlots} slot={slot} />
        </figure>
      </section>

      {error ? <p className={styles.error} role="alert">{error}</p> : null}

      {/* Marcos. */}
      <section className={`${styles.block} ${styles[`rarity_${frameRarity(frameDef.id)}`]}`}>
        <header className={styles.blockHead}>
          <h3>Marcos</h3>
          <span className={styles.count}><Sparkles size={14} aria-hidden="true" /> <b>{ownedCount}</b> / {CARD_FRAMES.length}</span>
        </header>
        <ul className={styles.strip} ref={frameStrip}>
          {frames.map((frame) => {
            const status = statusOf(frame.id)
            const locked = status !== 'owned' && status !== 'claimable'
            return (
              <li key={frame.id}>
                <button
                  type="button"
                  className={[
                    styles.tile,
                    styles[`rarity_${frameRarity(frame.id)}`],
                    frame.id === selectedFrame ? styles.tileOn : '',
                    locked ? styles.tileLocked : '',
                  ].filter(Boolean).join(' ')}
                  aria-pressed={frame.id === selectedFrame}
                  aria-label={`${frame.name}${frame.id === current ? ', equipado' : status === 'claimable' ? ', por reclamar' : locked ? ', por conseguir' : ''}`}
                  onClick={() => setSelectedFrame(frame.id)}
                >
                  <TileArt frame={frame.id} photo={photo} />
                  {frame.id === current ? <span className={styles.badgeOn} aria-hidden="true"><Check size={11} /></span> : null}
                  {status === 'claimable' ? <span className={styles.badgeNew} aria-hidden="true">¡Nuevo!</span> : null}
                  {locked ? <span className={styles.badgeLock} aria-hidden="true"><Lock size={11} /></span> : null}
                  <span className={styles.tileName}>{frame.name}</span>
                </button>
              </li>
            )
          })}
        </ul>
        <div className={styles.detail}>
          <div className={styles.detailText}>
            <span className={styles.rarityChip}>{FRAME_RARITY_LABEL[frameRarity(frameDef.id)]}</span>
            <strong>{frameDef.name}</strong>
            <span className={styles.detailNote}>
              {frameStatus === 'claimable'
                ? frameView?.source === 'gift' ? (frameView.note ?? 'Un regalo de Lunelia') : '¡Reto conseguido! Reclámalo y es tuyo.'
                : frameStatus === 'owned' && frameView?.source === 'gift' ? (frameView.note ?? 'Regalo de Lunelia') : frameDef.unlock}
            </span>
            {frameDef.when ? <span className={styles.detailNote}>Se luce {frameDef.when.charAt(0).toLowerCase() + frameDef.when.slice(1)}</span> : null}
            {frameLocked && frameView && !outOfSeason && frameView.goals.some((goal) => goal.target > 1) ? <GoalBars goals={frameView.goals} /> : null}
          </div>
          {frameStatus === 'claimable' ? (
            <button type="button" className={styles.equip} disabled={saving !== null} onClick={() => void claimFrame(frameDef.id)}>
              <Gift size={15} aria-hidden="true" /> {saving === `claim:${frameDef.id}` ? 'Reclamando…' : 'Reclamar'}
            </button>
          ) : frameStatus === 'owned' ? (
            frameDef.id === current ? (
              <span className={styles.detailActions}>
                <span className={styles.equipped}><Check size={15} aria-hidden="true" /> Equipado</span>
                {hasChosenFrame ? (
                  <button type="button" className={styles.unequip} disabled={saving !== null} onClick={() => void wearFrame(null)}>
                    {saving === 'auto' ? 'Quitando…' : 'Quitar'}
                  </button>
                ) : null}
              </span>
            ) : outOfSeason ? (
              <span className={styles.lockedNote}>Fuera de temporada</span>
            ) : (
              <button type="button" className={styles.equip} disabled={saving !== null} onClick={() => void wearFrame(frameDef.id)}>
                {saving === frameDef.id ? 'Equipando…' : 'Equipar'}
              </button>
            )
          ) : (
            <span className={styles.lockedNote}><Lock size={13} aria-hidden="true" /> {frameView?.giftOnly ? 'Solo de regalo' : 'Por conseguir'}</span>
          )}
        </div>
      </section>

      {/* Vitrina: elige un hueco y luego el trofeo. */}
      <section className={styles.block}>
        <header className={styles.blockHead}>
          <h3>Tu vitrina</h3>
          <span className={styles.count}>{chosenKeys.length} / {SHOWCASE_MAX}</span>
        </header>
        <p className={styles.hint}>Toca un hueco y elige abajo el trofeo que quieres poner.</p>
        <ol className={styles.shelf}>
          {slots.map((item, index) => (
            <li key={index}>
              <button
                type="button"
                className={`${styles.slot} ${index === slot ? styles.slotOn : ''}`}
                aria-pressed={index === slot}
                aria-label={item ? `Hueco ${index + 1}: ${item.name}` : `Hueco ${index + 1}, libre`}
                onClick={() => { setSlot(index); setSelectedTrophy(null) }}
              >
                {item ? <img src={item.art} alt="" /> : <Plus size={20} aria-hidden="true" />}
              </button>
              <span className={styles.slotName}>{item?.name ?? 'Libre'}</span>
            </li>
          ))}
        </ol>
        {slots[slot] && !trophy ? (
          <button type="button" className={styles.removeSlot} disabled={savingShowcase} onClick={removeSlot}>
            <X size={13} aria-hidden="true" /> Quitar «{slots[slot]!.name}» de la vitrina
          </button>
        ) : null}
      </section>

      {/* Trofeos para la vitrina. */}
      <section className={styles.block}>
        <header className={styles.blockHead}>
          <h3><Trophy size={17} aria-hidden="true" /> Trofeos</h3>
          <span className={styles.count}><b>{trophies.filter((item) => item.earned).length}</b> / {trophies.length}</span>
        </header>
        <ul className={styles.strip}>
          {trophies.map((item) => {
            const inShowcase = Boolean(item.key && shown.includes(item.key))
            return (
              <li key={item.id}>
                <button
                  type="button"
                  className={[
                    styles.trophy,
                    styles[`rarity_${item.rarity}`],
                    item.id === selectedTrophy ? styles.tileOn : '',
                    item.earned ? '' : styles.tileLocked,
                  ].filter(Boolean).join(' ')}
                  aria-pressed={item.id === selectedTrophy}
                  onClick={() => setSelectedTrophy(item.id)}
                >
                  <img src={item.art} alt="" loading="lazy" />
                  {inShowcase ? <span className={styles.badgeOn} aria-hidden="true"><Check size={11} /></span> : null}
                  {!item.earned ? <span className={styles.badgeLock} aria-hidden="true"><Lock size={11} /></span> : null}
                  <span className={styles.tileName}>{item.name}</span>
                </button>
              </li>
            )
          })}
        </ul>
        {trophy ? (
          <div className={`${styles.detail} ${styles[`rarity_${trophy.rarity}`]}`}>
            <div className={styles.detailText}>
              <span className={styles.rarityChip}>{ACHIEVEMENT_RARITY_LABEL[trophy.rarity]}</span>
              <strong>{trophy.name}</strong>
              <span>
                {trophy.detail}
                {!trophy.earned && trophy.target > 1 ? ` · ${formatNumber(Math.min(trophy.value, trophy.target))} / ${formatNumber(trophy.target)}` : ''}
              </span>
            </div>
            {!trophy.earned ? (
              <span className={styles.lockedNote}><Lock size={13} aria-hidden="true" /> Por conseguir</span>
            ) : inSlotAlready ? (
              <span className={styles.equipped}><Check size={15} aria-hidden="true" /> En el hueco {slot + 1}</span>
            ) : (
              <button type="button" className={styles.equip} disabled={savingShowcase} onClick={equipTrophy}>
                Equipar en el hueco {slot + 1}
              </button>
            )}
          </div>
        ) : (
          <p className={styles.hint}>Toca un trofeo para verlo en tu ficha antes de equiparlo.</p>
        )}
      </section>
    </div>
  )
}

