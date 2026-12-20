import { describe, expect, it } from 'vitest'
import { buildPinchoRoutes, pinchoWeekKey, sanitizePinchoPote, type PinchoBar } from '../pinchoRoutes'

function bar(id: string, latitude: number, longitude: number): PinchoBar {
  return { companyId: id, slug: id, name: id, latitude, longitude, photo: '', address: '', description: '', days: [] }
}

// Calle Laurel (Logroño) y alrededores; «lejos» está a más de 2 km.
const laurel = [
  bar('a', 42.4656, -2.4462), bar('b', 42.4658, -2.4458), bar('c', 42.4660, -2.4455),
  bar('d', 42.4662, -2.4450), bar('e', 42.4652, -2.4466), bar('f', 42.4650, -2.4470),
]
const lejos = [bar('x', 42.4500, -2.4700), bar('y', 42.4501, -2.4702)]

describe('ruta de pincho pote', () => {
  it('junta como mucho 5 bares cercanos y deja fuera los que están lejos', () => {
    const routes = buildPinchoRoutes([...laurel, ...lejos], '2026-12-21', () => 'Logroño')
    expect(routes).toHaveLength(1)
    expect(routes[0].bars).toHaveLength(5)
    expect(routes[0].bars.every((item) => !['x', 'y'].includes(item.companyId))).toBe(true)
    expect(routes[0].walkMeters).toBeLessThan(700)
  })

  it('con menos de 3 bares cerca no hay ruta', () => {
    expect(buildPinchoRoutes(lejos, '2026-12-21', () => 'Logroño')).toHaveLength(0)
  })

  it('la semana empieza el lunes en hora de España', () => {
    expect(pinchoWeekKey(new Date('2026-12-20T22:30:00Z'))).toBe('2026-12-14') // domingo 23:30
    expect(pinchoWeekKey(new Date('2026-12-20T23:30:00Z'))).toBe('2026-12-21') // lunes 00:30
  })

  it('limpia lo que guarda el local', () => {
    expect(sanitizePinchoPote({ enabled: true, description: ' <b>Caña</b> + pincho ', days: [4, 4, 9, 5] }))
      .toEqual({ enabled: true, description: 'Caña + pincho', days: [4, 5] })
  })
})
