import * as XLSX from 'xlsx'
import { describe, expect, it } from 'vitest'
import { MENU_ALLERGEN_OPTIONS } from '../../data/menuAllergens'
import { getMenuExcelHeaders, getMenuExcelTemplateRows, parseMenuExcelBuffer } from '../menuExcelImport'

// El Excel de la carta: lo que se descarga se puede volver a subir tal cual, y
// los Excel hechos a mano por los locales se leen bien o explican qué falla.

function workbook(matrix: (string | number)[][]): ArrayBuffer {
  const book = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet(matrix), 'Carta')
  return XLSX.write(book, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer
}

function templateMatrix(): string[][] {
  return [
    getMenuExcelHeaders(),
    ...getMenuExcelTemplateRows().map((row) => [
      row.familia, row.nombre, row.descripcion, row.precio,
      ...MENU_ALLERGEN_OPTIONS.map((option) => row.allergenFlags[option.id] ?? 'no'),
    ]),
  ]
}

describe('Excel de la carta', () => {
  it('la plantilla descargada se vuelve a leer igual: familias, precios y alérgenos', () => {
    const result = parseMenuExcelBuffer(workbook(templateMatrix()))
    expect(result.errors).toEqual([])
    expect(result.rows.map((row) => [row.family, row.name, row.priceCents])).toEqual([
      ['Entrantes', 'Croquetas', 850],
      ['Carnes > Vacuno', 'Entrecot', 2400],
      ['', 'Tarta del día', 600],
    ])
    expect(result.rows[0]!.allergens.sort()).toEqual(['Gluten', 'Lactosa'])
    expect(result.rows.every((row) => row.warnings.length === 0)).toBe(true)
  })

  it('acepta cabeceras con otro nombre y tildes (Plato, Categoría, PVP)', () => {
    const result = parseMenuExcelBuffer(workbook([['Categoría', 'Plato', 'PVP'], ['Postres', 'Flan', '4,50 €']]))
    expect(result.rows[0]).toMatchObject({ family: 'Postres', name: 'Flan', priceCents: 450 })
  })

  it('encuentra la cabecera aunque haya un título encima', () => {
    const result = parseMenuExcelBuffer(workbook([['Carta de invierno'], [], ['nombre', 'precio'], ['Sopa', '6']]))
    expect(result.rows).toHaveLength(1)
    expect(result.rows[0]).toMatchObject({ name: 'Sopa', priceCents: 600, rowNumber: 4 })
  })

  it('precios con punto de miles, con coma o con número de Excel', () => {
    const result = parseMenuExcelBuffer(workbook([
      ['nombre', 'precio'],
      ['Mariscada', '1.250,00'],
      ['Caña', '2.5'],
      ['Menú', 12],
    ]))
    expect(result.rows.map((row) => row.priceCents)).toEqual([125000, 250, 1200])
  })

  it('una fila sin nombre se explica con su número de fila y no se importa', () => {
    const result = parseMenuExcelBuffer(workbook([['nombre', 'precio'], ['', '5'], ['Pan', '1']]))
    expect(result.errors).toEqual(['Fila 2: falta el nombre del producto.'])
    expect(result.rows.map((row) => row.name)).toEqual(['Pan'])
  })

  it('un precio que no se entiende avisa pero no pierde el plato', () => {
    const result = parseMenuExcelBuffer(workbook([['nombre', 'precio'], ['Pan', 'gratis']]))
    expect(result.rows[0]).toMatchObject({ name: 'Pan', priceCents: null })
    expect(result.rows[0]!.warnings[0]).toMatch(/Precio no válido/)
  })

  it('las filas vacías se saltan', () => {
    const result = parseMenuExcelBuffer(workbook([['nombre'], [''], ['Pan'], ['']]))
    expect(result.rows.map((row) => row.name)).toEqual(['Pan'])
  })

  it('sin columna «nombre» lo dice claro', () => {
    const result = parseMenuExcelBuffer(workbook([['producto_x', 'precio'], ['Pan', '1']]))
    expect(result.errors[0]).toMatch(/nombre/)
    expect(result.rows).toEqual([])
  })

  it('alérgenos en una sola columna, separados por comas', () => {
    const result = parseMenuExcelBuffer(workbook([['nombre', 'alérgenos'], ['Croquetas', 'gluten, lactosa'], ['Agua', 'no']]))
    expect(result.rows[0]!.allergens.sort()).toEqual(['Gluten', 'Lactosa'])
    expect(result.rows[1]!.allergens).toEqual([])
  })
})
