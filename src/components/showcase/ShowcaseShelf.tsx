import { X } from 'lucide-react'
import BadgeMedal from '../BadgeMedal'
import { SHOWCASE_MAX, type ShowcaseItem } from '../../data/showcase'
import styles from './ShowcaseShelf.module.css'

/**
 * Vitrina: hasta 5 medallas (insignias y trofeos) sobre una balda, con su
 * nombre debajo. En el panel enseña los huecos libres y deja quitar piezas.
 */
export default function ShowcaseShelf({
  items,
  editable = false,
  onRemove,
  size = 'md',
}: {
  items: ShowcaseItem[]
  /** Muestra los huecos libres (para elegir en el panel). */
  editable?: boolean
  onRemove?: (key: string) => void
  size?: 'sm' | 'md'
}) {
  const slots = editable ? Math.max(SHOWCASE_MAX, items.length) : items.length
  if (slots === 0) return null
  const medal = size === 'sm' ? 46 : 58
  return (
    <div className={`${styles.shelf} ${size === 'sm' ? styles.shelfSm : ''}`}>
      <ol className={styles.row} style={{ ['--slots' as string]: editable ? SHOWCASE_MAX : Math.max(items.length, 3) }}>
        {Array.from({ length: slots }, (_, index) => {
          const item = items[index]
          if (!item) {
            return (
              <li key={`empty-${index}`} className={styles.empty} aria-label="Hueco libre">
                <span className={styles.emptyMark} aria-hidden="true">{index + 1}</span>
                <span className={styles.ledge} aria-hidden="true" />
              </li>
            )
          }
          return (
            <li key={item.key} className={`${styles.piece} ${styles[`tier_${item.tier}`]}`}>
              <span className={styles.medal}>
                <BadgeMedal id={item.medal} tier={item.tier} size={medal} />
                {editable && onRemove ? (
                  <button
                    type="button"
                    className={styles.remove}
                    onClick={() => onRemove(item.key)}
                    aria-label={`Quitar ${item.name} de la vitrina`}
                  >
                    <X size={12} aria-hidden="true" />
                  </button>
                ) : null}
              </span>
              <span className={styles.ledge} aria-hidden="true" />
              <strong className={styles.name}>{item.name}</strong>
              <span className={styles.detail}>{item.detail}</span>
            </li>
          )
        })}
      </ol>
    </div>
  )
}
