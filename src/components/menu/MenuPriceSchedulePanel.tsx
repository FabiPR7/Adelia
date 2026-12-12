import { useEffect, useState } from 'react'
import { normalizeMenuPriceSchedule } from '../../utils/menuBulkEdit'
import type { MenuPriceSchedule } from '../../types/company'
import styles from './MenuPriceSchedulePanel.module.css'

interface MenuPriceSchedulePanelProps {
  schedule: MenuPriceSchedule
  saving: boolean
  onSave: (schedule: MenuPriceSchedule) => Promise<void>
  onClose: () => void
}

/**
 * Misma carta con otros precios a una hora (p. ej. «Noche» de 20:00 a 02:00). Fuera de
 * ese horario se cobra el precio normal; dentro, el de cada plato (o el normal si no tiene).
 */
function MenuPriceSchedulePanel({ schedule, saving, onSave, onClose }: MenuPriceSchedulePanelProps) {
  const [draft, setDraft] = useState<MenuPriceSchedule>(schedule)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => { setDraft(schedule) }, [schedule])

  const save = async () => {
    if (draft.enabled && draft.start === draft.end) {
      setError('La hora de empezar y la de terminar no pueden ser la misma.')
      return
    }
    setError(null)
    try {
      await onSave(normalizeMenuPriceSchedule(draft))
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : 'No se pudo guardar.')
    }
  }

  return (
    <section className={styles.panel} aria-labelledby="price-schedule-title">
      <div className={styles.head}>
        <strong id="price-schedule-title">Precios por horario</strong>
        <button type="button" className={styles.close} onClick={onClose} aria-label="Cerrar">×</button>
      </div>
      <p className={styles.hint}>Misma carta, otro precio a ciertas horas. Cambia solo.</p>

      <label className={styles.switchRow}>
        <input
          type="checkbox"
          checked={draft.enabled}
          onChange={(event) => setDraft({ ...draft, enabled: event.target.checked })}
        />
        Esta carta tiene otros precios a ciertas horas
      </label>

      {draft.enabled ? (
        <div className={styles.fields}>
          <label className={styles.field}>
            <span>Nombre</span>
            <input
              value={draft.label}
              maxLength={24}
              onChange={(event) => setDraft({ ...draft, label: event.target.value })}
              placeholder="Noche"
            />
          </label>
          <label className={styles.field}>
            <span>Desde</span>
            <input type="time" value={draft.start} onChange={(event) => setDraft({ ...draft, start: event.target.value })} />
          </label>
          <label className={styles.field}>
            <span>Hasta</span>
            <input type="time" value={draft.end} onChange={(event) => setDraft({ ...draft, end: event.target.value })} />
          </label>
        </div>
      ) : null}

      {draft.enabled ? (
        <p className={styles.hint}>
          Pon el precio de {(draft.label || 'noche').toLowerCase()} en cada plato o con «Editar varios».
        </p>
      ) : null}

      {error ? <p className={styles.error} role="alert">{error}</p> : null}

      <div className={styles.actions}>
        <button type="button" className={styles.save} onClick={() => void save()} disabled={saving}>
          {saving ? 'Guardando…' : 'Guardar horario'}
        </button>
      </div>
    </section>
  )
}

export default MenuPriceSchedulePanel
