import { describe, expect, it } from 'vitest'
import { arrangeDiscovery, type DiscoveryRotation } from '../discoveryRotation'

const rules: DiscoveryRotation = { sponsoredTop: 6, openSlotEvery: 3, minutes: 30, window: 100 }
const make = (id: string, featured = false) => ({ id, discoveryFeatured: featured })
const list = [
  make('n1'), make('n2'), make('s1', true), make('n3'), make('s2', true), make('n4'),
  make('s3', true), make('n5'), make('s4', true), make('n6'), make('n7'), make('n8'),
]

describe('orden de Buscar: patrocinados primero, pero rotando', () => {
  it('arriba van los patrocinados y, cada 3, uno sin patrocinar', () => {
    const out = arrangeDiscovery(list, { rotation: rules, seed: 7 })
    const top = out.slice(0, 5)
    expect(top.filter((item) => item.discoveryFeatured).length).toBeGreaterThanOrEqual(3)
    expect(top.some((item) => !item.discoveryFeatured)).toBe(true)
    expect(new Set(out.map((item) => item.id)).size).toBe(list.length)
  })

  it('el orden cambia según la visita y el tramo de tiempo', () => {
    const orders = new Set<string>()
    for (let seed = 1; seed <= 12; seed += 1) {
      orders.add(arrangeDiscovery(list, { rotation: rules, seed }).slice(0, 4).map((item) => item.id).join(','))
    }
    expect(orders.size).toBeGreaterThan(3)
    const a = arrangeDiscovery(list, { rotation: rules, seed: 5 }).map((item) => item.id).join()
    const b = arrangeDiscovery(list, { rotation: { ...rules, window: 101 }, seed: 5 }).map((item) => item.id).join()
    expect(a).not.toBe(b)
  })

  it('misma visita y mismo tramo: el mismo orden (no salta mientras miras)', () => {
    const a = arrangeDiscovery(list, { rotation: rules, seed: 9 }).map((item) => item.id).join()
    expect(arrangeDiscovery(list, { rotation: rules, seed: 9 }).map((item) => item.id).join()).toBe(a)
  })

  it('sin patrocinados, los primeros también se turnan', () => {
    const plain = list.filter((item) => !item.discoveryFeatured)
    const firsts = new Set<string>()
    for (let seed = 1; seed <= 12; seed += 1) firsts.add(arrangeDiscovery(plain, { rotation: rules, seed })[0].id)
    expect(firsts.size).toBeGreaterThan(1)
    expect(arrangeDiscovery(plain, { rotation: rules, seed: 3 })).toHaveLength(plain.length)
  })
})
