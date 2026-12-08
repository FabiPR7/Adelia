import { describe, expect, it, vi } from 'vitest'

vi.mock('../../firebase-admin.ts', () => ({ adminDb: { collection: () => ({ doc: () => ({}) }) } }))

const { searchWordsFor, searchKeyFor, matchingDishes } = await import('../restaurantIndex.ts')

describe('buscar por nombre en el servidor', () => {
  const words = searchWordsFor({ prefixed: ['Sushi Ginza', 'Logroño'], whole: ['Tacos al pastor'] })

  it('vale lo que vas escribiendo del nombre y del municipio, sin tildes', () => {
    expect(words).toEqual(expect.arrayContaining(['sus', 'sush', 'sushi', 'gin', 'ginza', 'log', 'logrono']))
  })

  it('de las características, solo palabras enteras', () => {
    expect(words).toEqual(expect.arrayContaining(['tacos', 'pastor']))
    expect(words).not.toContain('tac')
  })

  it('de los platos, desde la 4.ª letra', () => {
    const dishWords = searchWordsFor({ prefixed: [], whole: [], dishes: ['Croquetas de rabo', 'Pan'] })
    expect(dishWords).toEqual(expect.arrayContaining(['croq', 'croque', 'croquetas', 'rabo', 'pan']))
    expect(dishWords).not.toContain('cro')
  })

  it('dice qué platos coinciden con lo buscado', () => {
    const dishes = ['Tartar de atún', 'Croquetas de rabo', 'Croquetas de jamón ibérico']
    expect(matchingDishes(dishes, 'croquetas jamon')).toEqual(['Croquetas de jamón ibérico', 'Croquetas de rabo'])
    expect(matchingDishes(dishes, 'atun')).toEqual(['Tartar de atún'])
    expect(matchingDishes(dishes, 'pizza')).toEqual([])
    // Si buscas el nombre del local, no se dice plato.
    expect(matchingDishes(['Croquetas caseras'], 'croquetas', 'Croquetas Paca')).toEqual([])
  })

  it('se busca con la palabra más larga; las muy cortas no cuentan', () => {
    expect(searchKeyFor('Sushi gin')).toBe('sushi')
    expect(searchKeyFor('Logroño')).toBe('logrono')
    expect(searchKeyFor('a b')).toBeNull()
  })
})
