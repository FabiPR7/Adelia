import { useMemo, useState } from 'react'
import { Check, Plus } from 'lucide-react'
import BadgeMedal from '../../../components/BadgeMedal'
import ShowcaseShelf from '../../../components/showcase/ShowcaseShelf'
import { useCompanyDemo } from '../../../context/CompanyDemoContext'
import { SHOWCASE_MAX, cleanShowcaseKeys, showcaseCandidates } from '../../../data/showcase'
import { saveCompanyShowcase, type CompanyLeagueView } from '../../../services/companyGamification'
import { friendlyErrorMessage } from '../../../utils/friendlyError'
import arenaStyles from './Arena.module.css'
import styles from './ArenaShowcasePicker.module.css'

/**
 * «Tu vitrina»: el local elige hasta 5 insignias o trofeos que más le
 * representan. Se ven en su ficha, en el orden en que los pone.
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
  const candidates = useMemo(() => showcaseCandidates(data.badges ?? [], data.trophies), [data.badges, data.trophies])
  const keys = cleanShowcaseKeys(data.showcase, candidates)
  const byKey = new Map(candidates.map((item) => [item.key, item]))
  const items = keys.map((key) => byKey.get(key)).filter((item): item is NonNullable<typeof item> => Boolean(item))
  const full = keys.length >= SHOWCASE_MAX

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
      setError(`Tu vitrina ya tiene ${SHOWCASE_MAX}. Quita una pieza para poner otra.`)
      return
    }
    void save([...keys, key])
  }

  return (
    <section className={`${arenaStyles.card} ${styles.picker}`}>
      <div className={arenaStyles.cardHead}>
        <span className={arenaStyles.kicker}>Tu vitrina</span>
        <span className={arenaStyles.muted}>
          {keys.length} de {SHOWCASE_MAX} · así la ven tus clientes en tu ficha
        </span>
      </div>

      <div className={styles.stage}>
        <ShowcaseShelf items={items} editable onRemove={(key) => toggle(key)} />
      </div>

      {keys.length === 0 ? (
        <p className={styles.hint}>
          Si no eliges nada, en tu ficha salen tus mejores trofeos e insignias. Elige abajo las que más te representan.
        </p>
      ) : null}
      {error ? (
        <p className={styles.error} role="alert">{error}</p>
      ) : full ? (
        <p className={styles.hint}>Vitrina llena. Quita una pieza con la ✕ para poner otra.</p>
      ) : null}

      {candidates.length === 0 ? (
        <p className={styles.hint}>
          Aún no tienes insignias ni trofeos. Consigue tu primera insignia o sube al podio de tu ciudad y podrás lucirla aquí.
        </p>
      ) : (
        <>
          <h4 className={styles.subTitle}>Elige qué lucir</h4>
          <ul className={styles.options}>
            {candidates.map((item) => {
              const on = keys.includes(item.key)
              return (
                <li key={item.key}>
                  <button
                    type="button"
                    className={`${styles.option} ${on ? styles.optionOn : ''}`}
                    aria-pressed={on}
                    disabled={saving || (!on && full)}
                    onClick={() => toggle(item.key)}
                  >
                    <BadgeMedal id={item.medal} tier={item.tier} size={38} />
                    <span className={styles.optionText}>
                      <strong>{item.name}</strong>
                      <small>{item.detail}</small>
                    </span>
                    <span className={styles.optionState} aria-hidden="true">
                      {on ? <Check size={15} /> : <Plus size={15} />}
                    </span>
                  </button>
                </li>
              )
            })}
          </ul>
        </>
      )}
    </section>
  )
}
