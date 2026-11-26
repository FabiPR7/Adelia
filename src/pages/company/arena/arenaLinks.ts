import type { CompanyTab } from '../../../types/company'

/** Destino «Premios» de los avisos de marcos: ahora abre «Perfil competidor». */
export const REWARDS_ACTION_TAB = 'compite-rewards'

/** Convierte el destino de un aviso en una pestaña del panel. */
export function resolveArenaTab(actionTab: string): CompanyTab {
  if (actionTab !== REWARDS_ACTION_TAB) return actionTab as CompanyTab
  return 'compite-profile'
}
