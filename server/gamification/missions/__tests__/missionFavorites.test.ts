import { describe, expect, it, vi } from 'vitest'

// Los favoritos los escribe el cliente: solo cuentan los de locales que existen.

const { slugs, queries } = vi.hoisted(() => ({
  slugs: ['carol', 'la-barrica'],
  queries: [] as string[][],
}))

const empty = { get: async () => ({ docs: [] }) }
vi.mock('../../../firebase-admin.ts', () => ({
  adminDb: {
    collection: (name: string) => ({
      where: (field: string, _op: string, value: unknown) => {
        if (name === 'restaurantIndex' && field === 'slug') {
          queries.push(value as string[])
          const docs = (value as string[]).filter((slug) => slugs.includes(slug)).map((slug) => ({ data: () => ({ slug }) }))
          return { select: () => ({ get: async () => ({ docs }) }) }
        }
        return { limit: () => empty }
      },
    }),
    collectionGroup: () => ({
      where: () => ({ limit: () => empty, select: () => ({ limit: () => empty }) }),
    }),
    getAll: async () => [],
  },
}))
vi.mock('../../../trust/visitTrust.ts', () => ({
  loadOwners: async () => new Map(),
  filterTrustedReservations: () => ({ kept: [] }),
}))

const { loadMissionInputs } = await import('../evaluate.ts')
const customer = { uid: 'u1', email: '', emailVerified: false }

describe('favoritos en las misiones', () => {
  it('quita los nombres inventados y los repetidos', async () => {
    const inputs = await loadMissionInputs(customer, ['carol', 'Carol', 'inventado-1', 'inventado-2', 'la-barrica'])
    expect(inputs.favoriteSlugs).toEqual(['carol', 'la-barrica'])
  })

  it('no busca textos raros y pregunta en grupos de 30 como mucho', async () => {
    queries.length = 0
    const many = Array.from({ length: 70 }, (_, index) => `local-${index}`)
    const inputs = await loadMissionInputs(customer, [...many, '../hack', 'x'.repeat(200)])
    expect(inputs.favoriteSlugs).toEqual([])
    expect(queries.map((chunk) => chunk.length)).toEqual([30, 30, 10])
  })

  it('sin favoritos no lee nada', async () => {
    queries.length = 0
    const inputs = await loadMissionInputs(customer, undefined)
    expect(inputs.favoriteSlugs).toEqual([])
    expect(queries).toEqual([])
  })
})
