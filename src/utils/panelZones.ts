import type { CompanyTab } from '../types/company'

/**
 * Cada zona del panel tiene su color: así se sabe de un vistazo dónde estás
 * (Reservas en azul, Clientes en verde, Promociones en naranja…). Se usa en el
 * menú, la barra de arriba, la barra de abajo del móvil y los botones de Inicio.
 */
export type PanelZone = 'home' | 'reservations' | 'clients' | 'promos' | 'reports' | 'restaurant' | 'compite' | 'settings'

export const ZONE_COLORS: Record<PanelZone, { color: string; soft: string; dark: string; darkSoft: string }> = {
  home: { color: '#b4532a', soft: '#fbede5', dark: '#f0a27a', darkSoft: 'rgba(240, 162, 122, 0.16)' },
  reservations: { color: '#2563c9', soft: '#e8f0fc', dark: '#8fb6f2', darkSoft: 'rgba(143, 182, 242, 0.16)' },
  clients: { color: '#13845c', soft: '#e3f4ec', dark: '#7fd0ab', darkSoft: 'rgba(127, 208, 171, 0.16)' },
  promos: { color: '#d4650f', soft: '#fdeedd', dark: '#f5ae6b', darkSoft: 'rgba(245, 174, 107, 0.16)' },
  reports: { color: '#6a4bd0', soft: '#efeafc', dark: '#b9a5f3', darkSoft: 'rgba(185, 165, 243, 0.16)' },
  restaurant: { color: '#a8324a', soft: '#fbe8ec', dark: '#ee9aac', darkSoft: 'rgba(238, 154, 172, 0.16)' },
  compite: { color: '#a8780a', soft: '#fbf1d9', dark: '#e8c05a', darkSoft: 'rgba(232, 192, 90, 0.16)' },
  settings: { color: '#4f5b6b', soft: '#eceff3', dark: '#b4bfcc', darkSoft: 'rgba(180, 191, 204, 0.16)' },
}

export function zoneForTab(tab: CompanyTab): PanelZone {
  if (tab === 'home') return 'home'
  if (tab === 'reservations') return 'reservations'
  if (tab === 'clients-promotions') return 'promos'
  if (tab.startsWith('clients-')) return 'clients'
  if (tab.startsWith('reports-')) return 'reports'
  if (tab.startsWith('compite-')) return 'compite'
  if (tab === 'account' || tab === 'alerts' || tab === 'plan' || tab === 'appearance' || tab === 'help') return 'settings'
  return 'restaurant'
}

/**
 * Variables CSS de la zona para pintar con su color: --zone (texto e iconos),
 * --zone-soft (fondos suaves) y --zone-solid (fondo de botón con letra blanca,
 * igual en claro y en oscuro).
 */
export function zoneStyle(zone: PanelZone, theme: 'light' | 'dark' = 'light'): Record<string, string> {
  const colors = ZONE_COLORS[zone]
  return theme === 'dark'
    ? { '--zone': colors.dark, '--zone-soft': colors.darkSoft, '--zone-solid': colors.color }
    : { '--zone': colors.color, '--zone-soft': colors.soft, '--zone-solid': colors.color }
}
