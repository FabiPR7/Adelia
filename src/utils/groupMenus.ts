/**
 * Menús de grupo: el local ofrece menús cerrados para grupos (despedidas, cumpleaños,
 * cenas de empresa) y el cliente elige uno al reservar si van suficientes personas.
 * Las mismas reglas en el servidor, la web y la app.
 */
export interface GroupMenu {
  id: string
  name: string
  /** Precio por persona, en céntimos, con IVA. */
  pricePerPersonCents: number
  /** Desde cuántas personas se puede elegir. */
  minPax: number
  description: string
}

export const MAX_GROUP_MENUS = 6
export const GROUP_MENU_MIN_PAX = 2
export const GROUP_MENU_MAX_PAX = 200
const MAX_PRICE_CENTS = 100_000

function cleanText(value: unknown, max: number): string {
  return typeof value === 'string' ? value.replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim().slice(0, max) : ''
}

export function sanitizeGroupMenus(value: unknown): GroupMenu[] {
  if (!Array.isArray(value)) return []
  const seen = new Set<string>()
  const menus: GroupMenu[] = []
  for (const raw of value) {
    if (!raw || typeof raw !== 'object') continue
    const item = raw as Record<string, unknown>
    const name = cleanText(item.name, 60)
    const price = Math.round(Number(item.pricePerPersonCents))
    const minPax = Math.trunc(Number(item.minPax))
    if (!name || !Number.isFinite(price) || price <= 0 || price > MAX_PRICE_CENTS) continue
    if (!Number.isFinite(minPax) || minPax < GROUP_MENU_MIN_PAX || minPax > GROUP_MENU_MAX_PAX) continue
    let id = typeof item.id === 'string' && /^[a-z0-9-]{1,40}$/.test(item.id) ? item.id : ''
    if (!id || seen.has(id)) id = `menu-${menus.length + 1}-${Math.abs(hashString(name)).toString(36)}`
    seen.add(id)
    menus.push({ id, name, pricePerPersonCents: price, minPax, description: cleanText(item.description, 240) })
    if (menus.length >= MAX_GROUP_MENUS) break
  }
  return menus
}

function hashString(value: string): number {
  let hash = 0
  for (let index = 0; index < value.length; index += 1) hash = (hash * 31 + value.charCodeAt(index)) | 0
  return hash
}

/** Los menús que se pueden elegir para ese número de personas. */
export function groupMenusForPax(menus: GroupMenu[] | null | undefined, pax: number): GroupMenu[] {
  return (menus ?? []).filter((menu) => pax >= menu.minPax)
}

export function formatGroupMenuPrice(cents: number): string {
  const euros = cents / 100
  return `${euros.toLocaleString('es-ES', { minimumFractionDigits: Number.isInteger(euros) ? 0 : 2, maximumFractionDigits: 2 })} €`
}

/** La línea que se añade a la nota de la reserva (la ven el panel y el correo del local). */
export function groupMenuNoteLine(menu: GroupMenu, pax: number): string {
  return `Menú de grupo: ${menu.name} · ${formatGroupMenuPrice(menu.pricePerPersonCents)}/persona (${pax} personas, ${formatGroupMenuPrice(menu.pricePerPersonCents * pax)})`
}
