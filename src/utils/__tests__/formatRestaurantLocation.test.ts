import { describe, expect, it } from 'vitest'
import { formatRestaurantLocation } from '../publicBooking'
import type { PublicBookingCompany } from '../../services/publicApi'

const company = (fields: Partial<PublicBookingCompany>) => fields as PublicBookingCompany

describe('formatRestaurantLocation', () => {
  it('no repite la ciudad ni el código postal que ya están en la dirección', () => {
    expect(formatRestaurantLocation(company({
      location: 'Av. Solidaridad, 23, 26003 Logroño, La Rioja',
      municipality: 'Logroño',
      postalCode: '26003',
      country: 'España',
    }))).toBe('Av. Solidaridad, 23, 26003 Logroño, La Rioja · España')
  })

  it('añade lo que falta, sin importar las tildes', () => {
    expect(formatRestaurantLocation(company({
      location: 'Calle Mayor 1, Logrono',
      municipality: 'Logroño',
      postalCode: '26001',
      country: 'España',
    }))).toBe('Calle Mayor 1, Logrono · 26001 · España')
  })

  it('sin dirección, junta el resto', () => {
    expect(formatRestaurantLocation(company({ location: '', municipality: 'Haro', postalCode: '', country: 'España' })))
      .toBe('Haro · España')
  })
})
