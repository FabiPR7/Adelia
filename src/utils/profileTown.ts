/**
 * El pueblo o ciudad donde vive el cliente. «homeCity» es el sitio que eligió (Logroño);
 * «homeMunicipality» guarda la provincia o comunidad (La Rioja). Antes se miraba primero
 * «homeMunicipality» y se buscaba «La Rioja» como si fuera una ciudad. Solo si no hay
 * «homeCity» (perfiles antiguos) se usa el otro.
 */
export function profileTownName(profile: { homeCity?: string | null; homeMunicipality?: string | null } | null | undefined): string {
  return (profile?.homeCity || profile?.homeMunicipality || '').trim()
}
