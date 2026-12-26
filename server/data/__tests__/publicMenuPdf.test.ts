import { describe, expect, it, vi } from 'vitest'

type Data = Record<string, unknown>
const db: { planId: string; boards: Record<string, Data>; nodes: Record<string, Data> } = { planId: 'premium', boards: {}, nodes: {} }

function query(rows: () => Record<string, Data>, filters: [string, unknown][] = [], max = Infinity): unknown {
  return {
    where: (field: string, _op: string, value: unknown) => query(rows, [...filters, [field, value]], max),
    limit: (n: number) => query(rows, filters, n),
    get: async () => {
      const docs = Object.entries(rows())
        .filter(([, data]) => filters.every(([field, value]) => data[field] === value))
        .slice(0, max)
        .map(([id, data]) => ({ id, data: () => data }))
      return { docs, empty: docs.length === 0 }
    },
  }
}

vi.mock('../../firebase-admin.ts', () => ({
  adminDb: {
    collection: () => ({
      doc: () => ({
        get: async () => ({ exists: true, data: () => ({ planId: db.planId }) }),
        collection: (name: string) => query(() => (name === 'menuBoards' ? db.boards : db.nodes)),
      }),
    }),
  },
}))

const { listPublicCompanyMenu } = await import('../publicMenu.ts')

const PDF = 'https://res.cloudinary.com/demo/image/upload/carta.pdf'
const board = (pdfUrl: string) => ({ name: 'Carta', active: true, sortOrder: 0, pdfUrl, pdfPages: 2 })
const dish = { boardId: 'carta', nodeType: 'product', parentId: null, name: 'Croquetas', active: true }

describe('carta en PDF', () => {
  it('solo con el PDF, sin platos, el cliente ve la carta', async () => {
    Object.assign(db, { planId: 'premium', boards: { carta: board(PDF) }, nodes: {} })
    const menu = await listPublicCompanyMenu('solo-pdf')
    expect(menu.boards.map((item) => item.pdfUrl)).toEqual([PDF])
  })

  it('con PDF y platos, los platos siguen llegando (reseñas, promos)', async () => {
    Object.assign(db, { planId: 'premium', boards: { carta: board(PDF) }, nodes: { croquetas: dish } })
    const menu = await listPublicCompanyMenu('pdf-y-platos')
    expect(menu.boards).toHaveLength(1)
    expect(menu.nodes.map((item) => item.name)).toEqual(['Croquetas'])
  })

  it('sin PDF ni platos sigue sin enseñarse', async () => {
    Object.assign(db, { planId: 'premium', boards: { carta: board('') }, nodes: {} })
    expect((await listPublicCompanyMenu('vacia')).boards).toEqual([])
  })
})
