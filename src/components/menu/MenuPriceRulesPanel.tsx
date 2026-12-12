import { useEffect, useState } from 'react'
import { ChevronDown, ChevronUp, Plus, Trash2, X } from 'lucide-react'
import {
  formatRuleDate,
  MAX_PRICE_RULES,
  MAX_RULE_DATES,
  newPriceRuleId,
  normalizeMenuPriceRules,
  PRICE_RULE_PRESETS,
  WEEKDAYS,
} from '../../utils/menuBulkEdit'
import type { MenuPriceRule } from '../../types/company'
import styles from './MenuPriceRulesPanel.module.css'

interface MenuPriceRulesPanelProps {
  rules: MenuPriceRule[]
  saving: boolean
  onSave: (rules: MenuPriceRule[]) => Promise<void>
  onClose: () => void
}

/**
 * Tarifas de la carta: los mismos platos con otro precio ciertos días, horas o fechas
 * (fin de semana, noche, festivos…). Si coinciden dos, manda la de arriba.
 */
function MenuPriceRulesPanel({ rules, saving, onSave, onClose }: MenuPriceRulesPanelProps) {
  const [draft, setDraft] = useState<MenuPriceRule[]>(rules)
  const [dateInputs, setDateInputs] = useState<Record<string, string>>({})
  const [error, setError] = useState<string | null>(null)

  useEffect(() => { setDraft(rules) }, [rules])

  const update = (id: string, patch: Partial<MenuPriceRule>) =>
    setDraft((current) => current.map((rule) => (rule.id === id ? { ...rule, ...patch } : rule)))

  const move = (index: number, delta: number) =>
    setDraft((current) => {
      const next = [...current]
      const [item] = next.splice(index, 1)
      next.splice(index + delta, 0, item)
      return next
    })

  const addPreset = (preset: (typeof PRICE_RULE_PRESETS)[number]) =>
    setDraft((current) => [...current, { ...preset.rule, id: newPriceRuleId() }])

  const toggleDay = (rule: MenuPriceRule, day: number) =>
    update(rule.id, { days: rule.days.includes(day) ? rule.days.filter((item) => item !== day) : [...rule.days, day].sort() })

  const addDate = (rule: MenuPriceRule) => {
    const date = dateInputs[rule.id]
    if (!date || rule.dates.includes(date) || rule.dates.length >= MAX_RULE_DATES) return
    update(rule.id, { dates: [...rule.dates, date].sort() })
    setDateInputs((current) => ({ ...current, [rule.id]: '' }))
  }

  const save = async () => {
    const empty = draft.find((rule) => rule.days.length === 0 && rule.dates.length === 0)
    if (empty) {
      setError(`«${empty.label || 'Tarifa'}» no tiene días ni fechas.`)
      return
    }
    setError(null)
    try {
      await onSave(normalizeMenuPriceRules(draft.map((rule) => ({ ...rule, label: rule.label.trim() }))))
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : 'No se pudo guardar.')
    }
  }

  return (
    <section className={styles.panel} aria-labelledby="price-rules-title">
      <div className={styles.head}>
        <strong id="price-rules-title">Tarifas</strong>
        <button type="button" className={styles.iconBtn} onClick={onClose} aria-label="Cerrar">
          <X size={16} aria-hidden="true" />
        </button>
      </div>
      <p className={styles.hint}>Otro precio ciertos días u horas. Si coinciden dos, manda la de arriba.</p>

      {draft.map((rule, index) => (
        <div key={rule.id} className={styles.rule}>
          <div className={styles.ruleHead}>
            <input
              className={styles.nameInput}
              value={rule.label}
              maxLength={24}
              onChange={(event) => update(rule.id, { label: event.target.value })}
              aria-label="Nombre de la tarifa"
              placeholder="Fin de semana"
            />
            <button type="button" className={styles.iconBtn} onClick={() => move(index, -1)} disabled={index === 0} aria-label="Subir">
              <ChevronUp size={16} aria-hidden="true" />
            </button>
            <button type="button" className={styles.iconBtn} onClick={() => move(index, 1)} disabled={index === draft.length - 1} aria-label="Bajar">
              <ChevronDown size={16} aria-hidden="true" />
            </button>
            <button
              type="button"
              className={styles.iconBtn}
              onClick={() => setDraft((current) => current.filter((item) => item.id !== rule.id))}
              aria-label={`Quitar ${rule.label}`}
            >
              <Trash2 size={16} aria-hidden="true" />
            </button>
          </div>

          <div className={styles.days} role="group" aria-label="Días de la semana">
            {WEEKDAYS.map((day) => (
              <button
                key={day.id}
                type="button"
                className={rule.days.includes(day.id) ? styles.dayOn : styles.day}
                aria-pressed={rule.days.includes(day.id)}
                aria-label={day.label}
                title={day.label}
                onClick={() => toggleDay(rule, day.id)}
              >
                {day.short}
              </button>
            ))}
          </div>

          <div className={styles.hoursRow}>
            <div className={styles.segment} role="radiogroup" aria-label="Horas">
              <button type="button" role="radio" aria-checked={rule.allDay} className={rule.allDay ? styles.segmentOn : ''} onClick={() => update(rule.id, { allDay: true })}>
                Todo el día
              </button>
              <button
                type="button"
                role="radio"
                aria-checked={!rule.allDay}
                className={!rule.allDay ? styles.segmentOn : ''}
                onClick={() => update(rule.id, rule.start === rule.end ? { allDay: false, start: '20:00', end: '02:00' } : { allDay: false })}
              >
                Unas horas
              </button>
            </div>
            {rule.allDay ? null : (
              <span className={styles.times}>
                <input type="time" value={rule.start} onChange={(event) => update(rule.id, { start: event.target.value })} aria-label="Desde" />
                –
                <input type="time" value={rule.end} onChange={(event) => update(rule.id, { end: event.target.value })} aria-label="Hasta" />
              </span>
            )}
          </div>

          <div className={styles.datesRow}>
            <span className={styles.datesLabel}>Festivos o fechas:</span>
            <input
              type="date"
              value={dateInputs[rule.id] ?? ''}
              onChange={(event) => setDateInputs((current) => ({ ...current, [rule.id]: event.target.value }))}
              aria-label="Añadir fecha (festivo)"
            />
            <button type="button" className={styles.addDate} onClick={() => addDate(rule)} disabled={!dateInputs[rule.id]}>
              <Plus size={14} aria-hidden="true" />
              Fecha
            </button>
            {rule.dates.map((date) => (
              <span key={date} className={styles.dateChip}>
                {formatRuleDate(date)}
                <button type="button" onClick={() => update(rule.id, { dates: rule.dates.filter((item) => item !== date) })} aria-label={`Quitar ${formatRuleDate(date)}`}>
                  <X size={12} aria-hidden="true" />
                </button>
              </span>
            ))}
          </div>
        </div>
      ))}

      {draft.length < MAX_PRICE_RULES ? (
        <div className={styles.presets}>
          <span>Añadir:</span>
          {PRICE_RULE_PRESETS.map((preset) => (
            <button key={preset.label} type="button" className={styles.presetBtn} onClick={() => addPreset(preset)}>
              <Plus size={13} aria-hidden="true" />
              {preset.label}
            </button>
          ))}
        </div>
      ) : null}

      {error ? <p className={styles.error} role="alert">{error}</p> : null}

      <div className={styles.actions}>
        <button type="button" className={styles.save} onClick={() => void save()} disabled={saving}>
          {saving ? 'Guardando…' : 'Guardar tarifas'}
        </button>
      </div>
    </section>
  )
}

export default MenuPriceRulesPanel
