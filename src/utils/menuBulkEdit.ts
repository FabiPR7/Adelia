// Editar muchos platos a la vez y precios por horario. Lo usan el panel (para
// enseñar el «antes → después») y el servidor (para guardar): mismas cuentas.
import { MENU_ALLERGEN_OPTIONS } from '../data/menuAllergens'
import { isMenuCategoryAvailable, normalizeMenuCategoryAvailability } from './menuCategoryAvailability'
import type { MenuPriceSchedule } from '../types/company'

export type BulkPriceMode = 'add' | 'subtract' | 'percentUp' | 'percentDown' | 'set'
/** Qué precio se cambia: el normal o el del horario especial (p. ej. noche). */
export type BulkPriceTarget = 'regular' | 'alt'

export interface MenuBulkEdit {
  price?: { mode: BulkPriceMode; value: number; target: BulkPriceTarget }
  /** Quitar el precio especial (vuelven a cobrar el normal a esa hora). */
  clearAltPrice?: boolean
  allergensAdd?: string[]
  allergensRemove?: string[]
  active?: boolean
}

export interface BulkEditableNode {
  priceCents: number | null
  altPriceCents?: number | null
  allergens: string[]
  active: boolean
}

export interface BulkEditPatch {
  priceCents?: number
  altPriceCents?: number | null
  allergens?: string[]
  active?: boolean
}

export const MAX_PRICE_CENTS = 100_000_00
const MODES: BulkPriceMode[] = ['add', 'subtract', 'percentUp', 'percentDown', 'set']
const ALLERGEN_IDS = new Set(MENU_ALLERGEN_OPTIONS.map((option) => option.id))

function allergenList(raw: unknown): string[] {
  return Array.isArray(raw)
    ? [...new Set(raw.filter((item): item is string => typeof item === 'string' && ALLERGEN_IDS.has(item)))]
    : []
}

/** Lo que llega del panel, limpio (lo que no se entiende, se ignora). */
export function normalizeBulkEdit(raw: unknown): MenuBulkEdit {
  const value = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  const out: MenuBulkEdit = {}
  const price = value.price as Record<string, unknown> | undefined
  if (price && MODES.includes(price.mode as BulkPriceMode)) {
    const amount = Number(price.value)
    const isPercent = price.mode === 'percentUp' || price.mode === 'percentDown'
    if (Number.isFinite(amount) && amount >= 0 && amount <= (isPercent ? 100 : MAX_PRICE_CENTS / 100)) {
      out.price = { mode: price.mode as BulkPriceMode, value: amount, target: price.target === 'alt' ? 'alt' : 'regular' }
    }
  }
  if (value.clearAltPrice === true) out.clearAltPrice = true
  const add = allergenList(value.allergensAdd)
  const remove = allergenList(value.allergensRemove)
  if (add.length) out.allergensAdd = add
  if (remove.length) out.allergensRemove = remove
  if (typeof value.active === 'boolean') out.active = value.active
  return out
}

export function bulkEditIsEmpty(edit: MenuBulkEdit): boolean {
  return !edit.price && !edit.clearAltPrice && !edit.allergensAdd && !edit.allergensRemove && edit.active === undefined
}

/** Nuevo precio en céntimos. `null` = ese plato no tenía precio del que partir. */
export function applyPriceChange(current: number | null, mode: BulkPriceMode, value: number): number | null {
  if (mode === 'set') return clampPrice(Math.round(value * 100))
  if (current == null) return null
  switch (mode) {
    case 'add':
      return clampPrice(current + Math.round(value * 100))
    case 'subtract':
      return clampPrice(current - Math.round(value * 100))
    case 'percentUp':
      return clampPrice(Math.round(current * (1 + value / 100)))
    case 'percentDown':
      return clampPrice(Math.round(current * (1 - value / 100)))
    default:
      return current
  }
}

function clampPrice(cents: number): number {
  return Math.max(0, Math.min(MAX_PRICE_CENTS, cents))
}

/** Cambios que hay que guardar en un plato (vacío si no cambia nada). */
export function applyBulkEdit(node: BulkEditableNode, edit: MenuBulkEdit): BulkEditPatch {
  const patch: BulkEditPatch = {}
  if (edit.price) {
    const { mode, value, target } = edit.price
    if (target === 'regular') {
      const next = applyPriceChange(node.priceCents, mode, value)
      if (next != null && next !== node.priceCents) patch.priceCents = next
    } else {
      // El precio especial parte del normal si aún no tenía (noche = normal + 1 €).
      const base = node.altPriceCents ?? node.priceCents
      const next = applyPriceChange(base, mode, value)
      if (next != null && next !== node.altPriceCents) patch.altPriceCents = next
    }
  }
  if (edit.clearAltPrice && node.altPriceCents != null && patch.altPriceCents === undefined) {
    patch.altPriceCents = null
  }
  if (edit.allergensAdd || edit.allergensRemove) {
    const remove = new Set(edit.allergensRemove ?? [])
    const next = [...new Set([...node.allergens, ...(edit.allergensAdd ?? [])])].filter((item) => !remove.has(item))
    const same = next.length === node.allergens.length && next.every((item) => node.allergens.includes(item))
    if (!same) patch.allergens = next
  }
  if (edit.active !== undefined && edit.active !== node.active) patch.active = edit.active
  return patch
}

// ----- Precios por horario -----

export const DEFAULT_PRICE_SCHEDULE: MenuPriceSchedule = { enabled: false, label: 'Noche', start: '20:00', end: '02:00' }

export function normalizeMenuPriceSchedule(raw: unknown): MenuPriceSchedule {
  const value = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  const hours = normalizeMenuCategoryAvailability({
    enabled: value.enabled,
    start: value.start ?? DEFAULT_PRICE_SCHEDULE.start,
    end: value.end ?? DEFAULT_PRICE_SCHEDULE.end,
  })
  const label = typeof value.label === 'string' ? value.label.trim().slice(0, 24) : ''
  return { enabled: hours.enabled && hours.start !== hours.end, label: label || DEFAULT_PRICE_SCHEDULE.label, start: hours.start, end: hours.end }
}

/** true si ahora (hora de España) toca el precio especial. */
export function isPriceScheduleActive(schedule: MenuPriceSchedule | null | undefined, at: Date = new Date()): boolean {
  if (!schedule?.enabled) return false
  return isMenuCategoryAvailable({ enabled: true, start: schedule.start, end: schedule.end }, at)
}
