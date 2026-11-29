import {
  CLIENTS_SECTIONS,
  COMPITE_SECTIONS,
  REPORTS_SECTIONS,
  SETTINGS_SECTIONS,
  type CompanyTab,
} from '../../../types/company'

const KNOWN_TABS = new Set<string>([
  'home',
  'reservations',
  ...[CLIENTS_SECTIONS, COMPITE_SECTIONS, REPORTS_SECTIONS, SETTINGS_SECTIONS].flat().map((section) => section.id),
])

/** Destino «Premios» de los avisos de marcos: ahora abre «Perfil competidor». */
export const REWARDS_ACTION_TAB = 'compite-rewards'

/** Convierte el destino de un aviso en una pestaña del panel. */
export function resolveArenaTab(actionTab: string): CompanyTab {
  if (actionTab === REWARDS_ACTION_TAB) return 'compite-profile'
  // Un destino que ya no existe (avisos antiguos) lleva a Arena, no a una pantalla en blanco.
  return KNOWN_TABS.has(actionTab) ? (actionTab as CompanyTab) : 'compite-ranking'
}
