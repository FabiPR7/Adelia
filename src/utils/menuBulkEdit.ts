// Editar muchos platos a la vez y tarifas por día y hora. Lo usan el panel (para
// enseñar el «antes → después») y el servidor (para guardar): mismas cuentas.
import { MENU_ALLERGEN_OPTIONS } from '../data/menuAllergens'
import type { MenuPriceRule } from '../types/company'

export type BulkPriceMode = 'add' | 'subtract' | 'percentUp' | 'percentDown' | 'set'
/** Qué precio se cambia: 'regular' (el normal) o el id de una tarifa. */
export type BulkPriceTarget = string

export interface MenuBulkEdit {
  price?: { mode: BulkPriceMode; value: number; target: BulkPriceTarget }
  /** Quitar el precio de esa tarifa (vuelven a cobrar el normal en ese horario). */
  clearRuleId?: string
  allergensAdd?: string[]
  allergensRemove?: string[]
  active?: boolean
}

export interface BulkEditableNode {
  priceCents: number | null
  altPrices?: Record<string, number>
  allergens: string[]
  active: boolean
}

export interface BulkEditPatch {
  priceCents?: number
  altPrices?: Record<string, number>
  allergens?: string[]
  active?: boolean
}

export const MAX_PRICE_CENTS = 100_000_00
export const MAX_PRICE_RULES = 6
export const MAX_RULE_DATES = 60
const RULE_ID = /^[a-z0-9]{1,16}$/
const MODES: BulkPriceMode[] = ['add', 'subtract', 'percentUp', 'percentDown', 'set']
const ALLERGEN_IDS = new Set(MENU_ALLERGEN_OPTIONS.map((option) => option.id))

export function isPriceRuleId(value: unknown): value is string {
  return typeof value === 'string' && RULE_ID.test(value)
}

export function newPriceRuleId(): string {
  return Math.random().toString(36).slice(2, 10) || 'tarifa'
}

function allergenList(raw: unknown): string[] {
  return Array.isArray(raw)
    ? [...new Set(raw.filter((item): item is string => typeof item === 'string' && ALLERGEN_IDS.has(item)))]
    : []
}

/** Precios por tarifa de un plato, limpios (id válido, céntimos enteros, máx. 6). */
export function normalizeAltPrices(raw: unknown): Record<string, number> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {}
  const out: Record<string, number> = {}
  for (const [id, cents] of Object.entries(raw as Record<string, unknown>)) {
    if (Object.keys(out).length >= MAX_PRICE_RULES) break
    if (isPriceRuleId(id) && typeof cents === 'number' && Number.isFinite(cents)) {
      out[id] = Math.max(0, Math.min(MAX_PRICE_CENTS, Math.round(cents)))
    }
  }
  return out
}

/** Lo que llega del panel, limpio (lo que no se entiende, se ignora). */
export function normalizeBulkEdit(raw: unknown): MenuBulkEdit {
  const value = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  const out: MenuBulkEdit = {}
  const price = value.price as Record<string, unknown> | undefined
  if (price && MODES.includes(price.mode as BulkPriceMode)) {
    const amount = Number(price.value)
    const isPercent = price.mode === 'percentUp' || price.mode === 'percentDown'
    const target = price.target === undefined || price.target === 'regular' ? 'regular' : price.target
    if (
      Number.isFinite(amount) && amount >= 0 && amount <= (isPercent ? 100 : MAX_PRICE_CENTS / 100)
      && (target === 'regular' || isPriceRuleId(target))
    ) {
      out.price = { mode: price.mode as BulkPriceMode, value: amount, target: target as string }
    }
  }
  if (isPriceRuleId(value.clearRuleId)) out.clearRuleId = value.clearRuleId
  const add = allergenList(value.allergensAdd)
  const remove = allergenList(value.allergensRemove)
  if (add.length) out.allergensAdd = add
  if (remove.length) out.allergensRemove = remove
  if (typeof value.active === 'boolean') out.active = value.active
  return out
}

export function bulkEditIsEmpty(edit: MenuBulkEdit): boolean {
  return !edit.price && !edit.clearRuleId && !edit.allergensAdd && !edit.allergensRemove && edit.active === undefined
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
  const alt = { ...(node.altPrices ?? {}) }
  let altChanged = false
  if (edit.price) {
    const { mode, value, target } = edit.price
    if (target === 'regular') {
      const next = applyPriceChange(node.priceCents, mode, value)
      if (next != null && next !== node.priceCents) patch.priceCents = next
    } else {
      // El precio de la tarifa parte del normal si aún no tenía (finde = normal + 1 €).
      const next = applyPriceChange(alt[target] ?? node.priceCents, mode, value)
      if (next != null && next !== alt[target]) {
        alt[target] = next
        altChanged = true
      }
    }
  }
  if (edit.clearRuleId && alt[edit.clearRuleId] !== undefined) {
    delete alt[edit.clearRuleId]
    altChanged = true
  }
  if (altChanged) patch.altPrices = alt
  if (edit.allergensAdd || edit.allergensRemove) {
    const remove = new Set(edit.allergensRemove ?? [])
    const next = [...new Set([...node.allergens, ...(edit.allergensAdd ?? [])])].filter((item) => !remove.has(item))
    const same = next.length === node.allergens.length && next.every((item) => node.allergens.includes(item))
    if (!same) patch.allergens = next
  }
  if (edit.active !== undefined && edit.active !== node.active) patch.active = edit.active
  return patch
}

// ----- Tarifas por día, hora y fechas -----

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/

/** 1 = lunes … 7 = domingo. */
export const WEEKDAYS: Array<{ id: number; short: string; label: string }> = [
  { id: 1, short: 'L', label: 'Lunes' },
  { id: 2, short: 'M', label: 'Martes' },
  { id: 3, short: 'X', label: 'Miércoles' },
  { id: 4, short: 'J', label: 'Jueves' },
  { id: 5, short: 'V', label: 'Viernes' },
  { id: 6, short: 'S', label: 'Sábado' },
  { id: 7, short: 'D', label: 'Domingo' },
]

export const PRICE_RULE_PRESETS: Array<{ label: string; rule: Omit<MenuPriceRule, 'id'> }> = [
  { label: 'Fin de semana', rule: { label: 'Fin de semana', days: [6, 7], dates: [], allDay: true, start: '00:00', end: '00:00' } },
  { label: 'Noche', rule: { label: 'Noche', days: [1, 2, 3, 4, 5, 6, 7], dates: [], allDay: false, start: '20:00', end: '02:00' } },
  { label: 'Festivos', rule: { label: 'Festivos', days: [], dates: [], allDay: true, start: '00:00', end: '00:00' } },
  { label: 'Otra', rule: { label: 'Tarifa', days: [], dates: [], allDay: true, start: '00:00', end: '00:00' } },
]

export function normalizeMenuPriceRule(raw: unknown): MenuPriceRule | null {
  const value = (raw && typeof raw === 'object' ? raw : null) as Record<string, unknown> | null
  if (!value || !isPriceRuleId(value.id)) return null
  const label = typeof value.label === 'string' ? value.label.trim().slice(0, 24) : ''
  const days = Array.isArray(value.days)
    ? [...new Set(value.days.filter((day): day is number => Number.isInteger(day) && day >= 1 && day <= 7))].sort()
    : []
  const dates = Array.isArray(value.dates)
    ? [...new Set(value.dates.filter((date): date is string => typeof date === 'string' && ISO_DATE.test(date)))].sort().slice(-MAX_RULE_DATES)
    : []
  const start = typeof value.start === 'string' && HHMM.test(value.start) ? value.start : '00:00'
  const end = typeof value.end === 'string' && HHMM.test(value.end) ? value.end : '00:00'
  // Mismas horas de inicio y fin = todo el día.
  const allDay = value.allDay === true || start === end
  return { id: value.id, label: label || 'Tarifa', days, dates, allDay, start, end }
}

export function normalizeMenuPriceRules(raw: unknown): MenuPriceRule[] {
  if (!Array.isArray(raw)) return []
  const seen = new Set<string>()
  const out: MenuPriceRule[] = []
  for (const item of raw) {
    const rule = normalizeMenuPriceRule(item)
    if (!rule || seen.has(rule.id)) continue
    seen.add(rule.id)
    out.push(rule)
    if (out.length >= MAX_PRICE_RULES) break
  }
  return out
}

interface MadridNow {
  date: string
  minutes: number
}

function madridNow(at: Date): MadridNow {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/Madrid',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(at)
  const read = (type: string) => parts.find((part) => part.type === type)?.value ?? '0'
  return {
    date: `${read('year')}-${read('month')}-${read('day')}`,
    minutes: Number(read('hour')) * 60 + Number(read('minute')),
  }
}

function isoWeekday(date: string): number {
  const day = new Date(`${date}T12:00:00Z`).getUTCDay()
  return day === 0 ? 7 : day
}

function previousDate(date: string): string {
  const previous = new Date(`${date}T12:00:00Z`)
  previous.setUTCDate(previous.getUTCDate() - 1)
  return previous.toISOString().slice(0, 10)
}

function toMinutes(time: string): number {
  const [hours, minutes] = time.split(':').map(Number)
  return hours * 60 + minutes
}

function dayMatches(rule: MenuPriceRule, date: string): boolean {
  return rule.dates.includes(date) || rule.days.includes(isoWeekday(date))
}

/**
 * ¿Toca esta tarifa ahora (hora de España)? Un horario que pasa de medianoche cuenta
 * para el día en que empieza: «viernes de 20:00 a 02:00» incluye el sábado a la 01:00.
 */
export function isPriceRuleActive(rule: MenuPriceRule, at: Date = new Date()): boolean {
  const now = madridNow(at)
  if (rule.allDay) return dayMatches(rule, now.date)
  const start = toMinutes(rule.start)
  const end = toMinutes(rule.end)
  if (start < end) return dayMatches(rule, now.date) && now.minutes >= start && now.minutes < end
  return (now.minutes >= start && dayMatches(rule, now.date))
    || (now.minutes < end && dayMatches(rule, previousDate(now.date)))
}

/** La tarifa que manda ahora: si coinciden varias, la primera de la lista. */
export function activePriceRule(rules: MenuPriceRule[] | null | undefined, at: Date = new Date()): MenuPriceRule | null {
  return rules?.find((rule) => isPriceRuleActive(rule, at)) ?? null
}

export function formatRuleDate(date: string): string {
  const [year, month, day] = date.split('-').map(Number)
  return new Date(Date.UTC(year, month - 1, day)).toLocaleDateString('es-ES', { day: 'numeric', month: 'short', timeZone: 'UTC' })
}

/** «S D · todo el día», «Todos los días · 20:00–02:00», «3 fechas · todo el día». */
export function describePriceRule(rule: MenuPriceRule): string {
  const parts: string[] = []
  if (rule.days.length === 7) parts.push('Todos los días')
  else if (rule.days.length) parts.push(rule.days.map((day) => WEEKDAYS[day - 1].short).join(' '))
  if (rule.dates.length) parts.push(rule.dates.length === 1 ? formatRuleDate(rule.dates[0]) : `${rule.dates.length} fechas`)
  if (parts.length === 0) parts.push('Sin días')
  parts.push(rule.allDay ? 'todo el día' : `${rule.start}–${rule.end}`)
  return parts.join(' · ')
}
