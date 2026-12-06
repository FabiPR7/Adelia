import { useId } from 'react'
import { Clock } from 'lucide-react'
import type { OpenHoursFilter } from '../utils/openingHoursFilter'
import styles from './DiscoveryOpenHoursFilter.module.css'

interface DiscoveryOpenHoursFilterProps {
  value: OpenHoursFilter | null
  onChange: (value: OpenHoursFilter | null) => void
}

/** «Abierto ahora», «Abre pronto» o «Abierto a las…» (la hora que elijas, también de madrugada). */
function DiscoveryOpenHoursFilter({ value, onChange }: DiscoveryOpenHoursFilterProps) {
  const timeId = useId()
  const atTime = value?.kind === 'at' ? value.time : ''
  const toggle = (kind: 'now' | 'soon') => onChange(value?.kind === kind ? null : { kind })

  return (
    <div className={styles.row} role="group" aria-label="Filtrar por horario">
      <span className={styles.label}>
        <Clock size={14} aria-hidden="true" /> Horario
      </span>
      <button
        type="button"
        className={value?.kind === 'now' ? styles.chipActive : styles.chip}
        aria-pressed={value?.kind === 'now'}
        onClick={() => toggle('now')}
      >
        Abierto ahora
      </button>
      <button
        type="button"
        className={value?.kind === 'soon' ? styles.chipActive : styles.chip}
        aria-pressed={value?.kind === 'soon'}
        onClick={() => toggle('soon')}
      >
        Abre pronto
      </button>
      <label htmlFor={timeId} className={atTime ? styles.timeChipActive : styles.timeChip}>
        <span>A las</span>
        <input
          id={timeId}
          type="time"
          step={900}
          value={atTime}
          aria-label="Abierto a esta hora"
          onChange={(event) => onChange(event.target.value ? { kind: 'at', time: event.target.value } : null)}
        />
      </label>
      {value ? (
        <button type="button" className={styles.clear} onClick={() => onChange(null)}>
          Quitar
        </button>
      ) : null}
    </div>
  )
}

export default DiscoveryOpenHoursFilter
