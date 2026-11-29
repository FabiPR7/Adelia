import { describe, expect, it, vi } from 'vitest'

vi.mock('../../firebase-admin.ts', () => ({ adminDb: { collection: () => ({ doc: () => ({}) }) } }))

const { searchWordsFor, searchKeyFor } = await import('../restaurantIndex.ts')

describe('buscar por nombre en el servidor', () => {
  const words = searchWordsFor({ prefixed: ['Sushi Ginza', 'Logroño'], whole: ['Tacos al pastor'] })

  it('vale lo que vas escribiendo del nombre y del municipio, sin tildes', () => {
    expect(words).toEqual(expect.arrayContaining(['sus', 'sush', 'sushi', 'gin', 'ginza', 'log', 'logrono']))
  })

  it('de la carta, solo palabras enteras', () => {
    expect(words).toEqual(expect.arrayContaining(['tacos', 'pastor']))
    expect(words).not.toContain('tac')
  })

  it('se busca con la palabra más larga; las muy cortas no cuentan', () => {
    expect(searchKeyFor('Sushi gin')).toBe('sushi')
    expect(searchKeyFor('Logroño')).toBe('logrono')
    expect(searchKeyFor('a b')).toBeNull()
  })
})
