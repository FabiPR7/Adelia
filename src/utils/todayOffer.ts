/**
 * «Mesas libres hoy»: un aviso corto que el local lanza en un día flojo
 * («20 % hoy de 20 a 22 h»). Sale en su ficha hasta la hora que diga, solo ese día,
 * y llega a quienes lo tienen en favoritos. Las mismas reglas en servidor, web y app.
 */
export interface TodayOffer {
  text: string
  /** Día en España (AAAA-MM-DD). */
  day: string
  /** Hasta qué hora vale (HH:MM, hora de España). */
  until: string
}

export const TODAY_OFFER_MAX_TEXT = 120

export function madridToday(now = new Date()): { day: string; time: string } {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Madrid', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(now)
  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? '00'
  return { day: `${get('year')}-${get('month')}-${get('day')}`, time: `${get('hour')}:${get('minute')}` }
}

export function cleanTodayOfferText(value: unknown): string {
  return typeof value === 'string'
    ? value.replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim().slice(0, TODAY_OFFER_MAX_TEXT)
    : ''
}

export function isValidOfferTime(value: unknown): value is string {
  return typeof value === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(value)
}

export function parseTodayOffer(value: unknown): TodayOffer | null {
  if (!value || typeof value !== 'object') return null
  const raw = value as Record<string, unknown>
  const text = cleanTodayOfferText(raw.text)
  const day = typeof raw.day === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(raw.day) ? raw.day : ''
  if (!text || !day || !isValidOfferTime(raw.until)) return null
  return { text, day, until: raw.until }
}

/** Vale hoy y aún no ha pasado la hora. */
export function activeTodayOffer(value: unknown, now = new Date()): TodayOffer | null {
  const offer = parseTodayOffer(value)
  if (!offer) return null
  const { day, time } = madridToday(now)
  return offer.day === day && time < offer.until ? offer : null
}
