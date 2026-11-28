/**
 * La foto que el local marca como principal (★) en «Perfil». Si no hay, la primera;
 * y si no tiene fotos, el logo. Antes varios sitios cogían siempre la primera subida.
 */
export function companyMainPhoto(data: Record<string, unknown> | undefined): string {
  const photos = Array.isArray(data?.photos)
    ? data.photos.filter((item): item is string => typeof item === 'string' && item.trim().length > 0).map((item) => item.trim())
    : []
  const index = typeof data?.mainPhotoIndex === 'number' && Number.isInteger(data.mainPhotoIndex)
    ? Math.max(0, Math.min(photos.length - 1, data.mainPhotoIndex))
    : 0
  const logo = typeof data?.logoUrl === 'string' ? data.logoUrl.trim() : ''
  return photos[index] ?? photos[0] ?? logo
}
