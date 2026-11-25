import type { CompanyTab } from '../../../types/company'

/** Destino «Premios» de los avisos de marcos: abre Arena directamente en Premios. */
export const REWARDS_ACTION_TAB = 'compite-rewards'
const KEY = 'adelia.arenaView'

/** Convierte el destino de un aviso en una pestaña del panel (y recuerda si iba a Premios). */
export function resolveArenaTab(actionTab: string): CompanyTab {
  if (actionTab !== REWARDS_ACTION_TAB) return actionTab as CompanyTab
  try {
    sessionStorage.setItem(KEY, 'rewards')
  } catch {
    // Sin almacenamiento: se abre Arena en su vista normal.
  }
  return 'compite-ranking'
}

/** Si un aviso pidió abrir Premios, lo devuelve una vez. */
export function takePendingArenaView(): 'rewards' | null {
  try {
    const value = sessionStorage.getItem(KEY)
    sessionStorage.removeItem(KEY)
    return value === 'rewards' ? 'rewards' : null
  } catch {
    return null
  }
}
