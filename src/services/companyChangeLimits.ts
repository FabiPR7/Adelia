import { isDemoCompanyId } from '../data/companyPanelDemo'
import { callCompanyApi } from './companyApi'

/** Datos del local que solo se pueden cambiar unas pocas veces al año. */
export type LockedProfileField = 'name' | 'venueTypes' | 'municipality'

export interface LockedFieldStatus {
  remaining: number
  max: number
  /** Cuándo se libera el siguiente cambio (ISO), si ya no quedan. */
  nextAt: string | null
}

export type ProfileChangeLimits = Record<LockedProfileField, LockedFieldStatus>

/** Lo decide el servidor (con las reglas de la base de datos). Si falla, no se bloquea nada aquí. */
export async function fetchProfileChangeLimits(companyId: string): Promise<ProfileChangeLimits | null> {
  if (isDemoCompanyId(companyId)) return null
  try {
    const data = await callCompanyApi<{ limits?: ProfileChangeLimits }>(
      `/${encodeURIComponent(companyId)}/settings/change-limits`,
      'GET',
      undefined,
      'No se pudieron cargar los límites.',
    )
    return data.limits ?? null
  } catch {
    return null
  }
}

export function formatLockDate(iso: string | null): string {
  if (!iso) return ''
  return new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'long', year: 'numeric' }).format(new Date(iso))
}
