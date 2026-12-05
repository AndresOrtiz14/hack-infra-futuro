import { describe, expect, it } from 'vitest'
import escribirExcel from 'write-excel-file/universal'
import { PLANTILLA_DE_CLIENTES, PLANTILLA_DE_PRODUCTOS, plantillaEnCsv, plantillaEnExcel } from './carga-inicial'
import {
  PlanillaIlegibleError,
  celdaATexto,
  decodificarTexto,
  filasDeLaGrilla,
  leerPlanilla,
  tipoDeArchivo,
} from './planilla'

/** Un texto con tildes guardado como lo guarda Excel en Windows: Windows-1252, un byte por letra. */
function enWindows1252(texto: string): Uint8Array<ArrayBuffer> {
  return Uint8Array.from(texto, (letra) => {
    const codigo = letra.charCodeAt(0)
    if (codigo > 0xff) throw new Error(`"${letra}" no cabe en el ejemplo`)
    return codigo
  })
}

describe('leerPlanilla con Excel (.xlsx)', () => {
  it('lee la plantilla de productos que bajamos, con sus tildes y la fila de cada ejemplo', async () => {
    // La prueba de ida y vuelta: lo que el comerciante baja es lo que después sube.
    const leida = await leerPlanilla(await plantillaEnExcel(PLANTILLA_DE_PRODUCTOS))

    expect(leida.encabezados).toEqual([
      'producto',
      'precio',
      'stock',
      'codigo',
      'costo',
      'categoria',
      'marca',
      'unidad',
      'iva',
      'stockminimo',
      'sku',
    ])
    expect(leida.filas.map((f) => f.numero)).toEqual([2, 3])
    expect(leida.filas[1].celdas).toMatchObject({
      producto: 'Pan amasado',
      precio: '2500',
      // Número con decimales: con COMA, que es como lo lee el servidor.
      stock: '12,5',
      categoria: 'Panadería',
      unidad: 'kg',
    })
    // El código de barras entero, no en notación científica.
    expect(leida.filas[0].celdas.codigo).toBe('7801234567890')
  })

  it('lee la de clientes con la ñ en los datos', async () => {
    const leida = await leerPlanilla(await plantillaEnExcel(PLANTILLA_DE_CLIENTES))
    expect(leida.filas[0].celdas).toMatchObject({
      cliente: 'Comercial Los Andes',
      rut: '76.543.210-3',
      telefono: '+56 9 1234 5678',
      comuna: 'Ñuñoa',
      razonsocial: 'Comercial Los Andes SpA',
    })
  })

  it('cuenta las filas como el Excel: con el título arriba y las vacías del medio', async () => {
    const archivo = await escribirExcel([
      [null, null],
      ['Categoría', 'Producto', 'Stock mínimo'],
      ['Lácteos', 'Leche entera', 12],
      [null, null, null],
      ['Panadería', 'Hallulla', 3.75],
    ]).toBlob()

    const leida = await leerPlanilla(archivo)

    expect(leida.filas).toEqual([
      { numero: 3, celdas: { categoria: 'Lácteos', producto: 'Leche entera', stockminimo: '12' } },
      { numero: 5, celdas: { categoria: 'Panadería', producto: 'Hallulla', stockminimo: '3,75' } },
    ])
  })
})

describe('leerPlanilla con CSV', () => {
  it('lee la plantilla en CSV (UTF-8 con BOM y punto y coma) con sus tildes', async () => {
    const leida = await leerPlanilla(new Blob([plantillaEnCsv(PLANTILLA_DE_PRODUCTOS)]))
    expect(leida.filas[1].celdas).toMatchObject({ producto: 'Pan amasado', stock: '12,5', categoria: 'Panadería' })
  })

  it('lee el CSV que guarda Excel en Windows (Windows-1252) sin romper los tildes', async () => {
    // Leído como UTF-8 a ciegas, "Categoría" llegaba como "Categor�a" y la
    // columna no se reconocía.
    const bytes = enWindows1252('Producto;Precio;Categoría\r\nPan amasado;2500;Panadería\r\nQueso mantecoso;8990;Lácteos\r\n')
    const leida = await leerPlanilla(new Blob([bytes]))

    expect(leida.encabezados).toEqual(['producto', 'precio', 'categoria'])
    expect(leida.filas[0].celdas.categoria).toBe('Panadería')
    expect(leida.filas[1]).toEqual({
      numero: 3,
      celdas: { producto: 'Queso mantecoso', precio: '8990', categoria: 'Lácteos' },
    })
  })

  it('lee un CSV en UTF-8 sin BOM, separado por comas', async () => {
    const leida = await leerPlanilla(new Blob(['Cliente,Comuna\nJosé Muñoz,Ñuñoa\n']))
    expect(leida.filas).toEqual([{ numero: 2, celdas: { cliente: 'José Muñoz', comuna: 'Ñuñoa' } }])
  })

  it('las líneas vacías cuentan para el número de fila', async () => {
    const leida = await leerPlanilla(new Blob(['Producto;Precio\n\nPan;2500\n;\nLeche;1290\n']))
    expect(leida.filas.map((f) => f.numero)).toEqual([3, 5])
  })
})

describe('lo que no es una planilla', () => {
  it('el .xls antiguo se rechaza diciendo qué hacer', async () => {
    const xls = new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, 0, 0])
    await expect(leerPlanilla(new Blob([xls]))).rejects.toThrow(/Excel antiguo \(\.xls\)/)
  })

  it('un PDF o una foto no se leen como texto', async () => {
    const pdf = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x00, 0x00])
    await expect(leerPlanilla(new Blob([pdf]))).rejects.toBeInstanceOf(PlanillaIlegibleError)
  })

  it('un .zip que no es Excel dice que no se pudo leer', async () => {
    const zipVacio = new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0, 0, 0, 0, 0, 0])
    await expect(leerPlanilla(new Blob([zipVacio]))).rejects.toThrow(/No pudimos leer ese Excel/)
  })

  it('reconoce el tipo por lo que trae adentro, no por el nombre', () => {
    expect(tipoDeArchivo(new Uint8Array([0x50, 0x4b, 0x03, 0x04]))).toBe('xlsx')
    expect(tipoDeArchivo(new TextEncoder().encode('Producto;Precio'))).toBe('texto')
  })
})

describe('decodificarTexto', () => {
  it('UTF-8 cuando lo es, y le saca el BOM', () => {
    expect(decodificarTexto(new TextEncoder().encode('\uFEFFÑandú'))).toBe('Ñandú')
  })

  it('Windows-1252 cuando no es UTF-8', () => {
    expect(decodificarTexto(enWindows1252('Ñandú'))).toBe('Ñandú')
  })
})

describe('filasDeLaGrilla', () => {
  it('ignora las columnas sin título y, si un título se repite, vale la primera', () => {
    const { encabezados, filas } = filasDeLaGrilla([
      ['Producto', '', 'Precio', 'Precio'],
      ['Pan', 'nota suelta', 2500, 9999],
    ])
    expect(encabezados).toEqual(['producto', 'precio'])
    expect(filas[0].celdas).toEqual({ producto: 'Pan', precio: '2500' })
  })

  it('una hoja vacía no trae nada', () => {
    expect(filasDeLaGrilla([[null], []])).toEqual({ encabezados: [], filas: [] })
  })
})

describe('celdaATexto', () => {
  it('escribe los números como en Chile y sin el ruido de la máquina', () => {
    expect(celdaATexto(1290)).toBe('1290')
    expect(celdaATexto(12.5)).toBe('12,5')
    expect(celdaATexto(0.1 + 0.2)).toBe('0,3')
  })

  it('el sí y el no en palabras, las fechas como se escriben acá', () => {
    expect(celdaATexto(true)).toBe('sí')
    expect(celdaATexto(new Date(Date.UTC(2026, 8, 15)))).toBe('15-09-2026')
    expect(celdaATexto(null)).toBe('')
    expect(celdaATexto('  Pan  ')).toBe('Pan')
  })
})
