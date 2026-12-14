import { describe, expect, it } from 'vitest'
import { splitNow, type NowRestaurant } from '../nowAvailability'

const place = (id: string, state: NowRestaurant['state'], lat: number, lng: number) =>
  ({ id, state, latitude: lat, longitude: lng }) as unknown as NowRestaurant

describe('Comer ahora: orden por cercanía', () => {
  const me = { lat: 42.4650, lng: -2.4450 }
  const items = [
    place('lejos', 'ask', 42.4700, -2.4480),
    place('cerca', 'ask', 42.4655, -2.4452),
    place('medio', 'ask', 42.4680, -2.4460),
    place('perdida', 'missed', 42.4651, -2.4450),
    place('libre', 'book', 42.4800, -2.4500),
  ]

  it('sin reserva: del más cercano al más lejano', () => {
    expect(splitNow(items, me).walkIn.map((item) => item.id)).toEqual(['cerca', 'medio', 'lejos'])
  })

  it('con reserva: primero los que tienen mesa ya', () => {
    expect(splitNow(items, me).booking.map((item) => item.id)).toEqual(['libre', 'perdida'])
  })

  it('sin ubicación se respeta el orden del servidor', () => {
    expect(splitNow(items).walkIn.map((item) => item.id)).toEqual(['lejos', 'cerca', 'medio'])
  })
})
