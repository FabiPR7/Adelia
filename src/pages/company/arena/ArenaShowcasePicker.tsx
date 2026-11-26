import { useMemo, useState } from 'react'
import { Check, Lock, Plus, Trophy } from 'lucide-react'
import ShowcaseShelf from '../../../components/showcase/ShowcaseShelf'
import { useCompanyDemo } from '../../../context/CompanyDemoContext'
import {
  ACHIEVEMENTS,
  ACHIEVEMENT_RARITY_LABEL,
  achievementArt,
  type AchievementRarity,
} from '../../../data/achievements'
import { SHOWCASE_MAX, cleanShowcaseKeys, showcaseCandidates } from '../../../data/showcase'
import { saveCompanyShowcase, type CompanyLeagueView } from '../../../services/companyGamification'
import { friendlyErrorMessage } from '../../../utils/friendlyError'
import { formatNumber } from '../../../utils/formatNumber'
import styles from './ArenaShowcasePicker.module.css'

type Filter = 'all' | 'earned' | 'locked'

interface RoomItem {
  /** Clave para la vitrina (solo los conseguidos). */
  key: string | null
  id: string
  art: string
  name: string
  detail: string
  rarity: AchievementRarity
  earned: boolean
  value: number
  target: number
  /** Trofeos de cocina sin el plato en la carta. */
  needsDish?: boolean
}

const RARITY_ORDER: AchievementRarity[] = ['legendary', 'epic', 'rare', 'common']

/**
 * «Tu vitrina» + «Sala de trofeos»: arriba la balda con lo que luce en su ficha
 * (hasta 5) y abajo todos los trofeos, los conseguidos en color y los que
 * faltan en gris con su progreso.
 */
export default function ArenaShowcasePicker({
  data,
  onShowcaseChange,
}: {
  data: CompanyLeagueView
  onShowcaseChange: (showcase: string[]) => void
}) {
  const demo = useCompanyDemo()
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [filter, setFilter] = useState<Filter>('all')
  const achievements = useMemo(() => data.achievements ?? [], [data.achievements])
  const candidates = useMemo(() => showcaseCandidates(achievements, data.trophies), [achievements, data.trophies])
  const keys = cleanShowcaseKeys(data.showcase, candidates)
  const byKey = new Map(candidates.map((item) => [item.key, item]))
  const items = keys.map((key) => byKey.get(key)).filter((item): item is NonNullable<typeof item> => Boolean(item))
  const full = keys.length >= SHOWCASE_MAX

  // Todos los trofeos de la sala.
  const room = useMemo<RoomItem[]>(() => {
    const status = new Map(achievements.map((item) => [item.id, item]))
    const list: RoomItem[] = []
    // Trofeos de la liga: uno por cada mes en el podio; si no tiene ninguno, el hueco en gris.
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
        needsDish: def.group === 'cuisine' && !earned && state?.hasDish === false,
      })
    }
    const ratio = (item: RoomItem) => (item.target > 0 ? item.value / item.target : 0)
    return list.sort((a, b) =>
      Number(b.earned) - Number(a.earned)
      || (a.earned
        ? RARITY_ORDER.indexOf(a.rarity) - RARITY_ORDER.indexOf(b.rarity)
        : ratio(b) - ratio(a)))
  }, [achievements, candidates])

  const earnedCount = room.filter((item) => item.earned).length
  const visible = room.filter((item) => (filter === 'earned' ? item.earned : filter === 'locked' ? !item.earned : true))

  const save = async (next: string[]) => {
    setError(null)
    if (demo) {
      onShowcaseChange(next)
      return
    }
    // Se ve al momento; si falla, se vuelve a lo de antes.
    const previous = keys
    onShowcaseChange(next)
    setSaving(true)
    try {
      onShowcaseChange(await saveCompanyShowcase(next))
    } catch (saveError) {
      onShowcaseChange(previous)
      setError(friendlyErrorMessage(saveError, 'No se pudo guardar la vitrina. Inténtalo de nuevo.'))
    } finally {
      setSaving(false)
    }
  }

  const toggle = (key: string) => {
    if (keys.includes(key)) {
      void save(keys.filter((item) => item !== key))
      return
    }
    if (full) {
      setError(`Tu vitrina ya tiene ${SHOWCASE_MAX}. Quita un trofeo con la ✕ para poner otro.`)
      return
    }
    void save([...keys, key])
  }

  return (
    <section className={styles.room}>
      <header className={styles.head}>
        <div>
          <span className={styles.kicker}>Tu vitrina</span>
          <h3>Lo que ven tus clientes en tu ficha</h3>
        </div>
        <span className={styles.count}>{keys.length} / {SHOWCASE_MAX}</span>
      </header>

      <div className={styles.stage}>
        <ShowcaseShelf items={items} editable onRemove={(key) => toggle(key)} />
      </div>
      {error ? (
        <p className={styles.error} role="alert">{error}</p>
      ) : keys.length === 0 ? (
        <p className={styles.hint}>Si no eliges nada, en tu ficha salen tus mejores trofeos. Toca abajo los que quieras lucir.</p>
      ) : full ? (
        <p className={styles.hint}>Vitrina llena. Quita un trofeo con la ✕ para poner otro.</p>
      ) : (
        <p className={styles.hint}>Toca un trofeo conseguido para ponerlo o quitarlo.</p>
      )}

      <div className={styles.roomHead}>
        <h4><Trophy size={18} aria-hidden="true" /> Sala de trofeos</h4>
        <span className={styles.roomCount}><b>{earnedCount}</b> / {room.length} conseguidos</span>
      </div>
      <div className={styles.filters} role="tablist" aria-label="Filtrar trofeos">
        {([
          ['all', 'Todos', room.length],
          ['earned', 'Conseguidos', earnedCount],
          ['locked', 'Por conseguir', room.length - earnedCount],
        ] as const).map(([id, label, count]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={filter === id}
            className={filter === id ? styles.filterOn : styles.filter}
            onClick={() => setFilter(id)}
          >
            {label} <span>{count}</span>
          </button>
        ))}
      </div>

      <ul className={styles.grid}>
        {visible.map((item) => {
          const inShowcase = item.key ? keys.includes(item.key) : false
          const pct = item.target > 0 ? Math.min(1, item.value / item.target) : 0
          const content = (
            <>
              <span className={styles.artWrap}>
                <img src={item.art} alt="" loading="lazy" className={styles.art} />
              </span>
              {inShowcase ? <span className={styles.badgeOn} aria-hidden="true"><Check size={12} /></span> : null}
              {!item.earned ? <span className={styles.badgeLock} aria-hidden="true"><Lock size={11} /></span> : null}
              <span className={styles.rarity}>{ACHIEVEMENT_RARITY_LABEL[item.rarity]}</span>
              <strong className={styles.name}>{item.name}</strong>
              <span className={styles.detail}>
                {item.needsDish ? 'Añade el plato a tu carta' : item.detail}
              </span>
              {!item.earned && item.target > 1 ? (
                <span className={styles.progress}>
                  <span className={styles.bar} aria-hidden="true"><span style={{ transform: `scaleX(${pct})` }} /></span>
                  <small>{formatNumber(Math.min(item.value, item.target))} / {formatNumber(item.target)}</small>
                </span>
              ) : null}
              {item.earned && item.key ? (
                <span className={inShowcase ? styles.actionOn : styles.action} aria-hidden="true">
                  {inShowcase ? <><Check size={12} /> En vitrina</> : <><Plus size={12} /> Lucir</>}
                </span>
              ) : null}
            </>
          )
          return (
            <li key={item.id}>
              {item.earned && item.key ? (
                <button
                  type="button"
                  className={`${styles.tile} ${styles[`rarity_${item.rarity}`]} ${inShowcase ? styles.tileOn : ''}`}
                  aria-pressed={inShowcase}
                  disabled={saving || (!inShowcase && full)}
                  onClick={() => toggle(item.key!)}
                >
                  {content}
                </button>
              ) : (
                <div className={`${styles.tile} ${styles[`rarity_${item.rarity}`]} ${styles.tileLocked}`}>
                  {content}
                </div>
              )}
            </li>
          )
        })}
      </ul>
    </section>
  )
}
