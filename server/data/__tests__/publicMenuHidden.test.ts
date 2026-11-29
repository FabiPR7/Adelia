import { describe, expect, it, vi } from 'vitest'

vi.mock('../../firebase-admin.ts', () => ({ adminDb: {} }))

const { withoutHiddenSections } = await import('../publicMenu.ts')

function node(id: string, parentId: string | null) {
  return {
    id, companyId: 'c', boardId: 'b', nodeType: parentId ? 'product' as const : 'family' as const, parentId,
    sortOrder: 0, name: id, description: '', allergens: [], priceCents: null, priceCurrency: 'EUR',
    photoUrl: '', active: true, availability: null,
  }
}

describe('withoutHiddenSections', () => {
  it('quita los platos y subsecciones de una sección oculta', () => {
    const nodes = [
      node('entrantes', null),
      node('croquetas', 'entrantes'),
      // «postres» está oculta: no llega, y lo de dentro tampoco debe verse.
      node('tartas', 'postres'),
      node('tarta-queso', 'tartas'),
      node('suelto', null),
    ]
    expect(withoutHiddenSections(nodes).map((item) => item.id)).toEqual(['entrantes', 'croquetas', 'suelto'])
  })
})
