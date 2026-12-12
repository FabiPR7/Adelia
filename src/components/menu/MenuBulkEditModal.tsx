import { useEffect, useMemo, useState } from 'react'
import { MENU_ALLERGEN_OPTIONS } from '../../data/menuAllergens'
import {
  applyBulkEdit,
  bulkEditIsEmpty,
  type BulkPriceMode,
  type BulkPriceTarget,
  type MenuBulkEdit,
} from '../../utils/menuBulkEdit'
import { formatMenuPrice, parseMenuPriceInput, sanitizeMenuPriceInput } from '../../utils/menuTree'
import type { MenuNode, MenuPriceRule } from '../../types/company'
import styles from './MenuBulkEditModal.module.css'

interface MenuBulkEditModalProps {
  open: boolean
  products: MenuNode[]
  rules: MenuPriceRule[]
  saving: boolean
  error: string | null
  onClose: () => void
  onApply: (edit: MenuBulkEdit) => void
}

const PRICE_MODES: Array<{ id: BulkPriceMode; label: string; unit: '€' | '%' }> = [
  { id: 'add', label: 'Subir', unit: '€' },
  { id: 'subtract', label: 'Bajar', unit: '€' },
  { id: 'percentUp', label: 'Subir', unit: '%' },
  { id: 'percentDown', label: 'Bajar', unit: '%' },
  { id: 'set', label: 'Poner', unit: '€' },
]

type Visibility = 'keep' | 'show' | 'hide'

/** Cambiar a la vez precio, precio de horario, alérgenos y visibilidad de los platos elegidos. */
function MenuBulkEditModal({ open, products, rules, saving, error, onClose, onApply }: MenuBulkEditModalProps) {
  const [priceOn, setPriceOn] = useState(false)
  const [target, setTarget] = useState<BulkPriceTarget>('regular')
  // «Quitar» el precio de la tarifa elegida (cobran el normal en ese horario).
  const [mode, setMode] = useState<BulkPriceMode>('add')
  const [amount, setAmount] = useState('1')
  const [clearRule, setClearRule] = useState(false)
  const [allergensAdd, setAllergensAdd] = useState<string[]>([])
  const [allergensRemove, setAllergensRemove] = useState<string[]>([])
  const [visibility, setVisibility] = useState<Visibility>('keep')

  useEffect(() => {
    if (!open) return
    setPriceOn(false)
    setTarget('regular')
    setMode('add')
    setAmount('1')
    setClearRule(false)
    setAllergensAdd([])
    setAllergensRemove([])
    setVisibility('keep')
  }, [open])

  const edit = useMemo<MenuBulkEdit>(() => {
    const value = (parseMenuPriceInput(amount) ?? -1) / 100
    return {
      ...(priceOn && clearRule && target !== 'regular' ? { clearRuleId: target } : {}),
      ...(priceOn && !(clearRule && target !== 'regular') && value >= 0 ? { price: { mode, value, target } } : {}),
      ...(allergensAdd.length ? { allergensAdd } : {}),
      ...(allergensRemove.length ? { allergensRemove } : {}),
      ...(visibility !== 'keep' ? { active: visibility === 'show' } : {}),
    }
  }, [priceOn, mode, amount, target, clearRule, allergensAdd, allergensRemove, visibility])

  const preview = useMemo(
    () => products.map((product) => ({ product, patch: applyBulkEdit(product, edit) })),
    [products, edit],
  )
  const changedCount = preview.filter((row) => Object.keys(row.patch).length > 0).length

  if (!open) return null

  const targetRule = rules.find((rule) => rule.id === target) ?? null
  const unit = PRICE_MODES.find((option) => option.id === mode)?.unit ?? '€'

  const toggleAllergen = (id: string, list: 'add' | 'remove') => {
    const [current, setCurrent, setOther] = list === 'add'
      ? [allergensAdd, setAllergensAdd, setAllergensRemove]
      : [allergensRemove, setAllergensRemove, setAllergensAdd]
    setCurrent(current.includes(id) ? current.filter((item) => item !== id) : [...current, id])
    setOther((other) => other.filter((item) => item !== id))
  }

  const priceText = (cents: number | null | undefined, currency: string) => (cents != null ? formatMenuPrice(cents, currency) : '—')

  return (
    <div className={styles.backdrop} role="presentation" onClick={saving ? undefined : onClose}>
      <div
        className={styles.modal}
        role="dialog"
        aria-modal="true"
        aria-labelledby="menu-bulk-title"
        onClick={(event) => event.stopPropagation()}
      >
        <h3 id="menu-bulk-title">
          Cambiar {products.length} {products.length === 1 ? 'plato' : 'platos'}
        </h3>
        <p className={styles.lead}>Solo se cambia lo que marques. Abajo ves cómo quedan antes de guardar.</p>

        <section className={styles.section}>
          <label className={styles.switchRow}>
            <input type="checkbox" checked={priceOn} onChange={(event) => setPriceOn(event.target.checked)} />
            <strong>Precio</strong>
          </label>
          {priceOn ? (
            <div className={styles.sectionBody}>
              {rules.length ? (
                <div className={styles.segment} role="radiogroup" aria-label="Qué precio">
                  {[{ id: 'regular', label: 'Precio normal' }, ...rules].map((rule) => (
                    <button
                      key={rule.id}
                      type="button"
                      role="radio"
                      aria-checked={target === rule.id}
                      className={target === rule.id ? styles.segmentOn : ''}
                      onClick={() => { setTarget(rule.id); setClearRule(false) }}
                    >
                      {rule.label}
                    </button>
                  ))}
                </div>
              ) : null}
              {clearRule && targetRule ? null : (
              <div className={styles.priceRow}>
                <div className={styles.segment} role="radiogroup" aria-label="Cómo cambiar el precio">
                  {PRICE_MODES.map((option) => (
                    <button
                      key={option.id}
                      type="button"
                      role="radio"
                      aria-checked={mode === option.id}
                      className={mode === option.id ? styles.segmentOn : ''}
                      onClick={() => setMode(option.id)}
                    >
                      {option.label} {option.unit === '%' ? '%' : option.id === 'set' ? 'precio' : '€'}
                    </button>
                  ))}
                </div>
                <label className={styles.amount}>
                  <input
                    inputMode="decimal"
                    value={amount}
                    onChange={(event) => setAmount(sanitizeMenuPriceInput(event.target.value))}
                    aria-label={unit === '%' ? 'Porcentaje' : 'Importe en euros'}
                  />
                  <span>{unit}</span>
                </label>
              </div>
              )}
              {targetRule ? (
                <label className={styles.switchRow}>
                  <input type="checkbox" checked={clearRule} onChange={(event) => setClearRule(event.target.checked)} />
                  Quitar el precio de «{targetRule.label}» (cobran el normal)
                </label>
              ) : null}
              {targetRule && !clearRule ? (
                <p className={styles.hint}>Si un plato no tiene precio de «{targetRule.label}», se parte del normal.</p>
              ) : null}
            </div>
          ) : null}
        </section>

        <section className={styles.section}>
          <strong className={styles.sectionTitle}>Alérgenos</strong>
                    <div className={styles.chipLabel}>Añadir</div>
          <div className={styles.chips}>
            {MENU_ALLERGEN_OPTIONS.map((option) => (
              <button
                key={option.id}
                type="button"
                className={allergensAdd.includes(option.id) ? styles.chipAdd : styles.chip}
                aria-pressed={allergensAdd.includes(option.id)}
                onClick={() => toggleAllergen(option.id, 'add')}
              >
                {option.icon} {option.label}
              </button>
            ))}
          </div>
          <div className={styles.chipLabel}>Quitar</div>
          <div className={styles.chips}>
            {MENU_ALLERGEN_OPTIONS.map((option) => (
              <button
                key={option.id}
                type="button"
                className={allergensRemove.includes(option.id) ? styles.chipRemove : styles.chip}
                aria-pressed={allergensRemove.includes(option.id)}
                onClick={() => toggleAllergen(option.id, 'remove')}
              >
                {option.icon} {option.label}
              </button>
            ))}
          </div>
        </section>

        <section className={styles.section}>
          <strong className={styles.sectionTitle}>En la carta</strong>
          <div className={styles.segment} role="radiogroup" aria-label="Visibilidad">
            {([['keep', 'No cambiar'], ['show', 'Mostrar'], ['hide', 'Ocultar']] as const).map(([id, label]) => (
              <button key={id} type="button" role="radio" aria-checked={visibility === id} className={visibility === id ? styles.segmentOn : ''} onClick={() => setVisibility(id)}>
                {label}
              </button>
            ))}
          </div>
        </section>

        <section className={styles.previewBlock} aria-live="polite">
          <strong className={styles.sectionTitle}>
            {bulkEditIsEmpty(edit) ? 'Elige qué cambiar' : `Cambian ${changedCount} de ${products.length}`}
          </strong>
          <ul className={styles.previewList}>
            {preview.slice(0, 40).map(({ product, patch }) => {
              const priceChanged = patch.priceCents !== undefined
              const altLines = rules
                .map((rule) => {
                  const before = product.altPrices?.[rule.id]
                  const after = patch.altPrices ? patch.altPrices[rule.id] : before
                  return { rule, before, after, changed: patch.altPrices !== undefined && before !== after }
                })
                .filter((line) => line.before !== undefined || line.after !== undefined)
              return (
                <li key={product.id} className={Object.keys(patch).length ? '' : styles.previewSame}>
                  <span className={styles.previewName}>{product.name}</span>
                  <span className={styles.previewPrice}>
                    {priceChanged ? (
                      <>
                        <s>{priceText(product.priceCents, product.priceCurrency)}</s> → {priceText(patch.priceCents, product.priceCurrency)}
                      </>
                    ) : priceText(product.priceCents, product.priceCurrency)}
                    {altLines.map(({ rule, before, after, changed }) => (
                      <span key={rule.id} className={styles.previewAlt}>
                        {rule.label}: {changed
                          ? <>{before !== undefined ? <s>{priceText(before, product.priceCurrency)}</s> : null} → {after === undefined ? 'normal' : priceText(after, product.priceCurrency)}</>
                          : priceText(after, product.priceCurrency)}
                      </span>
                    ))}
                  </span>
                </li>
              )
            })}
          </ul>
          {preview.length > 40 ? <p className={styles.hint}>Y {preview.length - 40} más.</p> : null}
        </section>

        {error ? <p className={styles.error} role="alert">{error}</p> : null}

        <div className={styles.actions}>
          <button type="button" className={styles.cancelBtn} onClick={onClose} disabled={saving}>
            Cancelar
          </button>
          <button
            type="button"
            className={styles.primaryBtn}
            onClick={() => onApply(edit)}
            disabled={saving || bulkEditIsEmpty(edit) || changedCount === 0}
          >
            {saving ? 'Guardando…' : `Guardar ${changedCount} ${changedCount === 1 ? 'plato' : 'platos'}`}
          </button>
        </div>
      </div>
    </div>
  )
}

export default MenuBulkEditModal
