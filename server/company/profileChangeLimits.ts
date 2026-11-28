// Datos del local que solo se pueden cambiar unas pocas veces al año: el nombre (es
// también el de acceso), el tipo de local (cuenta en las misiones de los clientes y en
// los trofeos) y el municipio (decide la liga de Compite). Cuántas veces y en cuántos
// días vive en la base de datos (appConfig/businessRules).
// Rellenarlos por primera vez (de vacío a algo) no cuenta como cambio.

export const LOCKED_PROFILE_FIELDS = ['name', 'venueTypes', 'municipality'] as const
export type LockedProfileField = (typeof LOCKED_PROFILE_FIELDS)[number]

export const LOCKED_FIELD_LABELS: Record<LockedProfileField, string> = {
  name: 'el nombre',
  venueTypes: 'el tipo de local',
  municipality: 'el municipio',
}

export interface LockedFieldStatus {
  /** Cambios que aún se pueden hacer en la ventana actual. */
  remaining: number
  max: number
  /** Cuándo se libera el siguiente cambio (ISO) si ya no quedan. */
  nextAt: string | null
}

export type ChangeLog = Partial<Record<LockedProfileField, string[]>>

interface LockedValues {
  name: string
  venueTypes: string[]
  municipality: string
}

function clean(value: unknown): string {
  return typeof value === 'string' ? value.trim().replace(/\s+/g, ' ').toLowerCase() : ''
}

function cleanList(value: unknown): string[] {
  return Array.isArray(value) ? [...new Set(value.map(clean).filter(Boolean))].sort() : []
}

/** Qué campos bloqueados cambian de verdad (y no estaban vacíos antes). */
export function changedLockedFields(
  current: Record<string, unknown>,
  next: Partial<LockedValues>,
): LockedProfileField[] {
  const changed: LockedProfileField[] = []
  if (next.name !== undefined && clean(current.name) && clean(current.name) !== clean(next.name)) {
    changed.push('name')
  }
  if (next.venueTypes !== undefined) {
    const before = cleanList(current.venueTypes)
    if (before.length > 0 && before.join('|') !== cleanList(next.venueTypes).join('|')) changed.push('venueTypes')
  }
  if (next.municipality !== undefined && clean(current.municipality) && clean(current.municipality) !== clean(next.municipality)) {
    changed.push('municipality')
  }
  return changed
}

export function parseChangeLog(value: unknown): ChangeLog {
  const log: ChangeLog = {}
  if (!value || typeof value !== 'object') return log
  for (const field of LOCKED_PROFILE_FIELDS) {
    const list = (value as Record<string, unknown>)[field]
    if (Array.isArray(list)) {
      log[field] = list.filter((item): item is string => typeof item === 'string' && !Number.isNaN(Date.parse(item)))
    }
  }
  return log
}

function inWindow(log: ChangeLog, field: LockedProfileField, nowMs: number, windowDays: number): string[] {
  const from = nowMs - windowDays * 86_400_000
  return (log[field] ?? []).filter((iso) => Date.parse(iso) > from).sort()
}

export function lockedFieldStatus(
  log: ChangeLog,
  field: LockedProfileField,
  rules: { max: number; windowDays: number },
  nowMs = Date.now(),
): LockedFieldStatus {
  const recent = inWindow(log, field, nowMs, rules.windowDays)
  const remaining = Math.max(0, rules.max - recent.length)
  const nextAt = remaining > 0 || recent.length === 0
    ? null
    : new Date(Date.parse(recent[recent.length - rules.max]) + rules.windowDays * 86_400_000).toISOString()
  return { remaining, max: rules.max, nextAt }
}

export function allLockedStatus(
  log: ChangeLog,
  rules: { max: number; windowDays: number },
  nowMs = Date.now(),
): Record<LockedProfileField, LockedFieldStatus> {
  return Object.fromEntries(
    LOCKED_PROFILE_FIELDS.map((field) => [field, lockedFieldStatus(log, field, rules, nowMs)]),
  ) as Record<LockedProfileField, LockedFieldStatus>
}

function formatDay(iso: string): string {
  return new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Europe/Madrid' })
    .format(new Date(iso))
}

/**
 * Comprueba los cambios y devuelve el registro nuevo para guardar, o el mensaje de error
 * si alguno ya no se puede cambiar.
 */
export function applyLockedChanges(
  log: ChangeLog,
  changed: LockedProfileField[],
  rules: { max: number; windowDays: number },
  nowMs = Date.now(),
): { error: string } | { log: ChangeLog } {
  for (const field of changed) {
    const status = lockedFieldStatus(log, field, rules, nowMs)
    if (status.remaining <= 0) {
      const when = status.nextAt ? ` Podrás volver a cambiarlo el ${formatDay(status.nextAt)}.` : ''
      return { error: `Ya has cambiado ${LOCKED_FIELD_LABELS[field]} ${rules.max} veces este año.${when} Si es un error, escríbenos.` }
    }
  }
  const next: ChangeLog = { ...log }
  for (const field of changed) {
    next[field] = [...inWindow(log, field, nowMs, rules.windowDays), new Date(nowMs).toISOString()]
  }
  return { log: next }
}
