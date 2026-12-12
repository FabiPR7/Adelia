import { describe, expect, it } from 'vitest'
import { copyMenuNodes, copyName } from '../menuCopy'
import type { MenuNode } from '../../types/company'

function node(id: string, parentId: string | null, nodeType: 'family' | 'product', sortOrder = 0, extra: Partial<MenuNode> = {}): MenuNode {
  return {
    id, companyId: 'c', boardId: 'b1', nodeType, parentId, sortOrder, name: id, description: '', allergens: ['Gluten'],
    priceCents: nodeType === 'product' ? 1000 : null, altPrices: {}, priceCurrency: 'EUR', photoUrl: '', active: true,
    availability: { enabled: false, start: '13:00', end: '16:00' }, createdAt: new Date(), updatedAt: new Date(), ...extra,
  }
}

const nodes = [
  node('entrantes', null, 'family', 0),
  node('frios', 'entrantes', 'family', 1),
  node('ensalada', 'frios', 'product', 0, { altPrices: { finde: 1200, viejo: 900 } }),
  node('croquetas', 'entrantes', 'product', 0),
  node('postres', null, 'family', 1),
  node('flan', 'postres', 'product', 0),
]

let counter = 0
const newId = () => `n${++counter}`

describe('copyMenuNodes', () => {
  it('copia una familia con subfamilias y platos, con ids nuevos y sin tocar la original', () => {
    counter = 0
    const copies = copyMenuNodes(nodes, ['entrantes'], {
      boardId: 'b2', parentId: null, firstSortOrder: 5, ruleIds: new Set(['finde']), rootName: () => 'Entrantes (copia)', newId,
    })
    expect(copies.map((copy) => copy.name)).toEqual(['Entrantes (copia)', 'croquetas', 'frios', 'ensalada'])
    expect(copies.every((copy) => copy.boardId === 'b2')).toBe(true)
    const [root, croquetas, frios, ensalada] = copies
    expect(root.parentId).toBeNull()
    expect(root.sortOrder).toBe(5)
    expect(frios.parentId).toBe(root.id)
    expect(ensalada.parentId).toBe(frios.id)
    expect(croquetas.parentId).toBe(root.id)
    // Solo se copian los precios de tarifas que existen en la carta de destino.
    expect(ensalada.altPrices).toEqual({ finde: 1200 })
    expect(ensalada.allergens).toEqual(['Gluten'])
    expect(new Set(copies.map((copy) => copy.id)).size).toBe(4)
    expect(copies.some((copy) => nodes.some((original) => original.id === copy.id))).toBe(false)
  })

  it('copia una carta entera respetando el orden', () => {
    counter = 0
    const copies = copyMenuNodes(nodes, ['postres', 'entrantes'], { boardId: 'b3', parentId: null, firstSortOrder: 0, ruleIds: new Set(), newId })
    expect(copies).toHaveLength(nodes.length)
    expect(copies.filter((copy) => copy.parentId === null).map((copy) => copy.name)).toEqual(['entrantes', 'postres'])
  })
})

describe('copyName', () => {
  it('no repite nombres', () => {
    expect(copyName('Entrantes', ['Entrantes'])).toBe('Entrantes (copia)')
    expect(copyName('Entrantes', ['Entrantes', 'entrantes (copia)'])).toBe('Entrantes (copia 2)')
  })
})
