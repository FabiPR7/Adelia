import type { PublicBookingCompany } from '../services/publicApi'

export function hasRestaurantProfile(company: PublicBookingCompany): boolean {
  return Boolean(
    company.description
    || company.municipality
    || company.postalCode
    || company.country
    || company.characteristics.length > 0
    || company.photos.length > 0
    || company.videos.length > 0,
  )
}

export function formatRestaurantLocation(company: PublicBookingCompany): string {
  // Sin repetir lo que la dirección ya dice (antes «…26003 Logroño, La Rioja · Logroño · España»).
  const plain = (text: string) => text.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim()
  const base = (company.location ?? '').trim()
  const extras = [company.municipality, company.postalCode, company.country]
    .filter((part): part is string => Boolean(part && part.trim()))
    .filter((part) => !plain(base).includes(plain(part)))
  return [base, ...extras].filter(Boolean).join(' · ')
}
