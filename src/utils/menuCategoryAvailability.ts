import type { MenuCategoryAvailability } from '../types/company'

export const DEFAULT_MENU_CATEGORY_AVAILABILITY: MenuCategoryAvailability = {
  enabled: false,
  start: '13:00',
  end: '16:00',
}

function timeToMinutes(time: string): number {
  const [hours, minutes] = time.split(':').map(Number)
  return hours * 60 + minutes
}

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/

/**
 * Minuto del día en España: los horarios de la carta son los del local. Antes se usaba
 * la hora del móvil del cliente (alguien de viaje veía «fuera de horario» sin serlo).
 */
function madridMinutes(at: Date): number {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/Madrid',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(at)
  const read = (type: string) => Number(parts.find((part) => part.type === type)?.value ?? 0)
  return read('hour') * 60 + read('minute')
}

export function normalizeMenuCategoryAvailability(raw: unknown): MenuCategoryAvailability {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_MENU_CATEGORY_AVAILABILITY }
  }

  const value = raw as Partial<MenuCategoryAvailability>

  // Solo horas «HH:MM» (antes se guardaba cualquier texto).
  return {
    enabled: Boolean(value.enabled),
    start: typeof value.start === 'string' && HHMM.test(value.start) ? value.start : DEFAULT_MENU_CATEGORY_AVAILABILITY.start,
    end: typeof value.end === 'string' && HHMM.test(value.end) ? value.end : DEFAULT_MENU_CATEGORY_AVAILABILITY.end,
  }
}

export function isMenuCategoryAvailable(
  availability: MenuCategoryAvailability,
  at: Date = new Date(),
): boolean {
  if (!availability.enabled || !availability.start || !availability.end) {
    return true
  }

  const nowMinutes = madridMinutes(at)
  const startMinutes = timeToMinutes(availability.start)
  const endMinutes = timeToMinutes(availability.end)

  if (startMinutes === endMinutes) {
    return false
  }

  if (startMinutes < endMinutes) {
    return nowMinutes >= startMinutes && nowMinutes < endMinutes
  }

  return nowMinutes >= startMinutes || nowMinutes < endMinutes
}

export function formatMenuCategoryAvailability(
  availability: MenuCategoryAvailability,
): string | null {
  if (!availability.enabled || !availability.start || !availability.end) {
    return null
  }

  return `${availability.start} – ${availability.end}`
}

export function validateMenuCategoryAvailability(
  availability: MenuCategoryAvailability,
  categoryName: string,
): string | null {
  if (!availability.enabled) {
    return null
  }

  const label = categoryName.trim() || 'la categoría'

  if (!availability.start || !availability.end) {
    return `Indica el horario de «${label}».`
  }

  if (availability.start === availability.end) {
    return `El horario de «${label}» no puede empezar y terminar a la misma hora.`
  }

  return null
}
