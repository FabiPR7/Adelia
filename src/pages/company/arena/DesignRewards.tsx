import { useEffect } from 'react'
import { Check, Lock, Palette } from 'lucide-react'
import { DESIGN_KIND_LABELS, DESIGN_UNLOCKS, type DesignKind, type DesignUnlock } from '../../../data/designUnlocks'
import { MENU_FONT_OPTIONS, MENU_TEMPLATE_PRESETS } from '../../../data/menuTemplates'
import { CARD_COLOR_PRESETS } from '../../../utils/qrCardDesigner'
import { refreshDesignUnlocks, useDesignUnlocks } from '../../../hooks/useDesignUnlocks'
import rewardStyles from './ArenaRewards.module.css'
import styles from './DesignRewards.module.css'

const KINDS: DesignKind[] = ['menuTemplate', 'menuFont', 'cardLayout', 'cardColors']

/** Muestra pequeña de cada diseño: color de la plantilla, «Aa» con la letra… */
function Sample({ unlock }: { unlock: DesignUnlock }) {
  if (unlock.kind === 'menuTemplate') {
    const preset = MENU_TEMPLATE_PRESETS.find((item) => item.id === unlock.refId)
    return <span className={styles.sample} style={{ background: preset?.swatch ?? '#ccc' }} aria-hidden="true" />
  }
  if (unlock.kind === 'menuFont') {
    const font = MENU_FONT_OPTIONS.find((item) => item.id === unlock.refId)
    return <span className={`${styles.sample} ${styles.sampleFont}`} style={{ fontFamily: font?.value }} aria-hidden="true">Aa</span>
  }
  if (unlock.kind === 'cardColors') {
    const preset = CARD_COLOR_PRESETS.find((item) => item.id === unlock.refId)
    return (
      <span className={styles.sample} style={{ background: preset?.colors.background }} aria-hidden="true">
        <span className={styles.sampleDot} style={{ background: preset?.colors.accent }} />
      </span>
    )
  }
  return <span className={`${styles.sample} ${styles.sampleFont}`} aria-hidden="true">QR</span>
}

/** Compite › Perfil competidor: diseños para la carta y los QR que se ganan con retos. */
export default function DesignRewards() {
  const unlocks = useDesignUnlocks()

  // Al entrar en Compite se comprueba si ha ganado alguno nuevo.
  useEffect(() => {
    void refreshDesignUnlocks()
  }, [])

  const owned = new Set(unlocks.owned)
  const won = DESIGN_UNLOCKS.filter((unlock) => owned.has(unlock.id)).length

  return (
    <section className={rewardStyles.block}>
      <header className={rewardStyles.blockHead}>
        <span className={rewardStyles.kicker}>
          <Palette size={13} aria-hidden="true" /> Diseños
        </span>
        <h3>Personaliza tu carta y tus QR</h3>
        <p>
          {unlocks.loading ? 'Comprobando tus diseños…' : `Tienes ${won} de ${DESIGN_UNLOCKS.length}. Los adornos de cupones y QR vienen con cada marco.`}
        </p>
      </header>
      {KINDS.map((kind) => (
        <div key={kind} className={styles.group}>
          <h4 className={styles.groupTitle}>{DESIGN_KIND_LABELS[kind]}</h4>
          <ul className={styles.list}>
            {DESIGN_UNLOCKS.filter((unlock) => unlock.kind === kind).map((unlock) => {
              const has = owned.has(unlock.id)
              const item = unlocks.progress.find((entry) => entry.id === unlock.id)
              const value = Math.min(item?.value ?? 0, unlock.target)
              const percent = Math.round((value / unlock.target) * 100)
              return (
                <li key={unlock.id} className={`${styles.item} ${has ? styles.itemOwned : ''}`}>
                  <Sample unlock={unlock} />
                  <span className={styles.text}>
                    <span className={styles.name}>{unlock.name}</span>
                    <span className={styles.goal}>{item?.label}</span>
                    {has ? null : (
                      <span className={styles.bar} role="progressbar" aria-valuemin={0} aria-valuemax={unlock.target} aria-valuenow={value}>
                        <span style={{ width: `${percent}%` }} />
                      </span>
                    )}
                  </span>
                  <span className={has ? styles.stateOwned : styles.stateLocked}>
                    {has ? <><Check size={13} aria-hidden="true" /> Tuyo</> : <><Lock size={12} aria-hidden="true" /> {value}/{unlock.target}</>}
                  </span>
                </li>
              )
            })}
          </ul>
        </div>
      ))}
    </section>
  )
}
