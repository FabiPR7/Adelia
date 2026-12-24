/** Zonas donde salen los locales con Compite, además de su sitio en Buscar. */
export const COMPITE_ZONES = ['compite_city', 'compite_nearby', 'compite_pincho'] as const
export type CompiteZone = (typeof COMPITE_ZONES)[number]

export const COMPITE_ZONE_LABELS: Record<CompiteZone, string> = {
  compite_city: '«Compiten en tu ciudad», en Buscar',
  compite_nearby: 'En las fichas de locales que no están en Lunelia',
  compite_pincho: 'En la ruta de pincho pote',
}

export function isCompiteZone(value: unknown): value is CompiteZone {
  return typeof value === 'string' && (COMPITE_ZONES as readonly string[]).includes(value)
}

export interface CompiteVisibility {
  impressions: number
  clicks: number
  zones: Array<{ id: CompiteZone; impressions: number; clicks: number }>
}
