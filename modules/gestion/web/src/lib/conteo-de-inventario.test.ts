import { describe, expect, it } from 'vitest'
import {
  diferenciaEnPalabras,
  juntarDiferencias,
  lecturaDelConteo,
  productoDelCodigo,
  contadosValidos,
  diferenciaDeLaFila,
  enTandas,
  leerPlanillaDelConteo,
  resumenDelConteo,
} from './conteo-de-inventario'

const productos = [
  { id: 'coca', nombre: 'Coca-Cola 1,5 L', codigo: '7801610001196', codigosAlternativos: ['COCA15'], unidad: 'un' },
  { id: 'pan', nombre: 'Pan amasado', codigo: null, unidad: 'kg' },
]

describe('la toma de inventario en la pantalla', () => {
  it('la diferencia se dice en unidades y en plata al costo', () => {
    expect(diferenciaDeLaFila(10, 12, 900)).toEqual({ unidades: -2, pesos: -1800 })
    expect(diferenciaDeLaFila(2.5, 2.2, 1000)).toEqual({ unidades: 0.3, pesos: 300 })
    expect(diferenciaDeLaFila(5, 5, null)).toEqual({ unidades: 0, pesos: null })
  })

  it('el resumen separa lo que falta de lo que sobra', () => {
    expect(
      resumenDelConteo([
        { contado: 10, sistema: 12, costo: 900 },
        { contado: 3, sistema: 1, costo: 500 },
        { contado: 4, sistema: 4, costo: 100 },
      ]),
    ).toEqual({ contados: 3, conDiferencia: 2, faltan: 1800, sobran: 1000 })
  })

  it('lo que no se escribió no cuenta, pero el cero sí', () => {
    expect(
      contadosValidos({
        coca: { valor: '0', momento: 'a' },
        pan: { valor: '', momento: 'b' },
        otro: { valor: 'x', momento: 'c' },
      }),
    ).toEqual([{ productoId: 'coca', contado: 0, momento: 'a' }])
  })

  it('se manda en tandas', () => {
    expect(enTandas([1, 2, 3, 4, 5], 2)).toEqual([[1, 2], [3, 4], [5]])
  })

  it('lee la planilla del conteo por código, código alternativo o nombre', () => {
    const leida = leerPlanillaDelConteo(
      {
        encabezados: ['codigo', 'producto', 'contado'],
        filas: [
          { numero: 2, celdas: { codigo: '7801610001196', producto: 'Coca', contado: '10' } },
          { numero: 3, celdas: { codigo: '', producto: 'pan  AMASADO', contado: '3,5' } },
          { numero: 4, celdas: { codigo: 'NOEXISTE', producto: 'Galletas', contado: '4' } },
          { numero: 5, celdas: { codigo: 'COCA15', producto: '', contado: '' } },
        ],
      },
      productos,
    )
    expect(leida.encontrados).toEqual([
      { productoId: 'coca', contado: 10 },
      { productoId: 'pan', contado: 3.5 },
    ])
    expect(leida.problemas).toEqual([{ fila: 4, motivo: 'No encontramos "Galletas" entre tus productos.' }])
  })

  it('sin columna de lo contado dice qué falta', () => {
    const leida = leerPlanillaDelConteo({ encabezados: ['codigo', 'producto'], filas: [] }, productos)
    expect(leida.encontrados).toEqual([])
    expect(leida.problemas[0].motivo).toMatch(/columna "Contado"/)
  })
})

describe('el escáner del conteo reconoce el código como el mostrador', () => {
  const productos = [
    { id: 'importado', codigo: '012345678905', codigosAlternativos: [] },
    { id: 'nacional', codigo: '7801234567890', codigosAlternativos: ['0049000028911'] },
  ]

  it('el UPC-A cargado se encuentra si la pistola manda el EAN-13 con cero adelante', () => {
    expect(productoDelCodigo('0012345678905', productos)?.id).toBe('importado')
  })

  it('el EAN-13 con cero cargado se encuentra si la pistola manda el UPC-A, también en los alternativos', () => {
    expect(productoDelCodigo('049000028911', productos)?.id).toBe('nacional')
  })

  it('el código exacto sigue igual, y uno que no está no encuentra nada', () => {
    expect(productoDelCodigo(' 7801234567890 ', productos)?.id).toBe('nacional')
    expect(productoDelCodigo('7809999999999', productos)).toBeUndefined()
    expect(productoDelCodigo('', productos)).toBeUndefined()
  })
})

describe('la diferencia en plata al guardar el conteo (24-10-2026)', () => {
  const pesos = (n: number) => `$${n}`
  const tanda = (plata: number, plataMovida: number, grande = false) => ({
    plata,
    plataMovida,
    porcentaje: 5,
    grande,
    productos: [{ productoId: String(plata), descripcion: 'Arroz', diferencia: -2, plata }],
  })

  it('dice cuánto faltó, al costo y sin IVA', () => {
    expect(diferenciaEnPalabras(tanda(-12000, 12000), pesos)).toEqual({
      titular: 'Faltó mercadería por $12000, al costo y sin IVA',
      detalle: null,
      grande: false,
    })
  })

  it('si faltó y sobró, dice también cuánto se movió en total', () => {
    expect(diferenciaEnPalabras(tanda(-2000, 8000), pesos)?.detalle).toBe(
      'En total se movieron $8000 entre lo que faltó y lo que sobró.',
    )
  })

  it('sin diferencia (o un servidor de antes) no dice nada', () => {
    expect(diferenciaEnPalabras(undefined, pesos)).toBeNull()
    expect(diferenciaEnPalabras(tanda(0, 0), pesos)).toBeNull()
  })

  it('las tandas se suman, y es grande si alguna lo fue', () => {
    const junta = juntarDiferencias(tanda(-1000, 1000), tanda(-30000, 30000, true))
    expect(junta?.plata).toBe(-31000)
    expect(junta?.grande).toBe(true)
    expect(junta?.productos[0].plata).toBe(-30000)
    expect(juntarDiferencias(undefined, tanda(-5, 5))?.plata).toBe(-5)
  })
})

describe('el escáner del conteo reconoce la caja y el SKU (revisión del 24-10)', () => {
  const lata = {
    id: 'lata',
    codigo: '7802100000005',
    codigosAlternativos: [],
    sku: 'CR-470',
    presentaciones: [
      { id: 'caja', nombre: 'Caja', equivalencia: 24, precio: null, precioDeVenta: 24000, codigo: '17802100000009', codigos: ['17802100000009'], paraVender: true, paraComprar: true },
    ],
  }

  it('el código de la caja suma lo que trae la caja', () => {
    expect(lecturaDelConteo('17802100000009', [lata])).toEqual({ producto: lata, suma: 24, presentacion: 'Caja' })
  })

  it('el código del producto suma uno, y el SKU también lo encuentra', () => {
    expect(lecturaDelConteo('7802100000005', [lata])).toMatchObject({ suma: 1, presentacion: null })
    expect(lecturaDelConteo('cr-470', [lata])).toMatchObject({ producto: lata, suma: 1 })
    expect(lecturaDelConteo('NO-ESTA', [lata])).toBeUndefined()
  })
})
