import { describe, expect, it } from 'vitest'
import type { FilaLibroCompras, FilaLibroVentas } from '../api/reportes'
import { alcanceDelIva, COLUMNAS_LIBRO_VENTAS, ivaDelMes, loQueQuedaDelIva, resumenDelMes } from './libro-ventas'
import { clp } from './format'
import { armarCsv } from './exportar'

const fila = (cambios: Partial<FilaLibroVentas>): FilaLibroVentas => ({
  fecha: '2026-09-15',
  tipoDocumento: 'boleta',
  folio: null,
  numero: 1,
  rutReceptor: null,
  razonSocial: null,
  neto: 840,
  exento: 0,
  iva: 160,
  total: 1000,
  anulada: false,
  ...cambios,
})

const celda = (encabezado: string, f: FilaLibroVentas) =>
  COLUMNAS_LIBRO_VENTAS.find((c) => c.encabezado === encabezado)!.valor(f)

describe('el libro de ventas para el contador', () => {
  it('el folio es el del SII', () => {
    expect(celda('Folio', fila({ folio: 801, numero: 1 }))).toBe(801)
  })

  it('SIN FOLIO NO PONE EL NÚMERO INTERNO en su lugar: el contador leería un folio que el SII no conoce', () => {
    expect(celda('Folio', fila({ folio: null, numero: 3 }))).toBe('')
  })

  it('el número interno va en su propia columna, para poder ubicar la venta', () => {
    expect(celda('N° interno', fila({ folio: 801, numero: 3 }))).toBe(3)
  })
})

describe('las notas en el libro', () => {
  it('la nota de crédito se nombra en palabras y resta, con su folio', () => {
    const nota = fila({ tipoDocumento: 'nota_credito', folio: 31, neto: -840, iva: -160, total: -1000 })
    expect(celda('Documento', nota)).toBe('Nota de crédito')
    expect(celda('Folio', nota)).toBe(31)
    expect(celda('Total', nota)).toBe(-1000)
  })

  it('la de débito y la boleta, también en palabras', () => {
    expect(celda('Documento', fila({ tipoDocumento: 'nota_debito' }))).toBe('Nota de débito')
    expect(celda('Documento', fila({ tipoDocumento: 'boleta' }))).toBe('Boleta')
  })
})

/**
 * #60 (revisión del 28-11-2026): el CSV marcaba "emitida" lo que el SII
 * rechazó y las notas que nunca salieron, y sumaba su IVA. El contador
 * declaraba un IVA que no calzaba con el Registro de Compras y Ventas.
 */
describe('lo que no cuenta va marcado y no suma', () => {
  const rechazada = fila({ estado: 'rechazada', folio: 802 })
  const notaSinSii = fila({ tipoDocumento: 'nota_credito', folio: null, sinDocumentoSii: true, neto: -840, iva: -160, total: -1000 })
  const anulada = fila({ anulada: true, estado: 'anulada' })
  const buena = fila({ estado: 'congelada', folio: 801 })

  it('la rechazada por el SII y la nota sin documento dicen que no cuentan', () => {
    expect(celda('Estado', rechazada)).toBe('rechazada por el SII, no cuenta')
    expect(celda('Estado', notaSinSii)).toBe('sin documento ante el SII, no cuenta')
    expect(celda('Estado', anulada)).toBe('anulada')
    expect(celda('Estado', buena)).toBe('emitida')
  })

  it('sus montos van en cero, y el total del papel en su propia columna', () => {
    for (const f of [rechazada, notaSinSii, anulada]) {
      for (const columna of ['Neto', 'Exento', 'IVA', 'Total']) expect(celda(columna, f)).toBe(0)
    }
    expect(celda('Total del documento', rechazada)).toBe(1000)
    expect(celda('IVA', buena)).toBe(160)
  })

  it('la suma de la columna IVA es solo lo que se declara', () => {
    const filas = [buena, rechazada, notaSinSii, anulada]
    const iva = filas.reduce((s, f) => s + Number(celda('IVA', f)), 0)
    expect(iva).toBe(160)
    expect(armarCsv(COLUMNAS_LIBRO_VENTAS, filas)).toContain('rechazada por el SII, no cuenta')
  })

  it('con un servidor de antes, sin estado, se lee como antes', () => {
    expect(celda('Estado', fila({}))).toBe('emitida')
    expect(celda('IVA', fila({}))).toBe(160)
  })
})

/** #63: el contador separaba a mano la boleta de la exenta y la factura de la exenta. */
describe('el tipo ante el SII de cada documento', () => {
  it('con su código, el que trae del SII', () => {
    expect(celda('Tipo SII', fila({ tipoDte: 39 }))).toBe('Boleta (39)')
    expect(celda('Tipo SII', fila({ tipoDte: 41, neto: 0, exento: 1000, iva: 0 }))).toBe('Boleta exenta (41)')
    expect(celda('Tipo SII', fila({ tipoDocumento: 'factura', tipoDte: 33 }))).toBe('Factura (33)')
    expect(celda('Tipo SII', fila({ tipoDocumento: 'factura', tipoDte: 34 }))).toBe('Factura exenta (34)')
    expect(celda('Tipo SII', fila({ tipoDocumento: 'nota_credito', tipoDte: 61 }))).toBe('Nota de crédito (61)')
    expect(celda('Tipo SII', fila({ tipoDocumento: 'nota_debito', tipoDte: 56 }))).toBe('Nota de débito (56)')
  })

  it('sin documento todavía, el que le toca por lo que lleva', () => {
    expect(celda('Tipo SII', fila({ tipoDte: null }))).toBe('Boleta (39)')
    expect(celda('Tipo SII', fila({ tipoDte: null, neto: 0, exento: 1000, iva: 0 }))).toBe('Boleta exenta (41)')
    expect(celda('Tipo SII', fila({ tipoDocumento: 'factura', neto: 0, exento: 5000, iva: 0 }))).toBe('Factura exenta (34)')
  })
})

/** #65: para ver los totales del mes había que bajar el archivo y sumarlo. */
describe('los totales del mes en la pantalla', () => {
  const compra = (cambios: Partial<FilaLibroCompras>): FilaLibroCompras => ({
    fecha: '2026-10-03',
    numeroDocumento: 'F-1',
    rutProveedor: null,
    proveedor: 'Distribuidora',
    neto: 10000,
    iva: 1900,
    total: 11900,
    anulada: false,
    ...cambios,
  })

  it('suma por tipo ante el SII, con la nota de crédito restando y sin lo que no cuenta', () => {
    const r = resumenDelMes(
      [
        fila({ tipoDte: 39 }),
        fila({ tipoDte: 39 }),
        fila({ tipoDte: 41, neto: 0, exento: 2000, iva: 0, total: 2000 }),
        fila({ tipoDocumento: 'nota_credito', tipoDte: 61, neto: -840, iva: -160, total: -1000 }),
        fila({ tipoDte: 39, estado: 'rechazada' }),
        fila({ tipoDte: 39, anulada: true }),
      ],
      [compra({}), compra({ anulada: true })],
    )

    expect(r.porTipo.map((t) => [t.nombre, t.cantidad, t.iva, t.total])).toEqual([
      ['Boleta', 2, 320, 2000],
      ['Boleta exenta', 1, 0, 2000],
      ['Nota de crédito', 1, -160, -1000],
    ])
    expect(r.total).toEqual({ cantidad: 4, neto: 840, exento: 2000, iva: 160, total: 3000 })
    expect(r.queNoCuentan).toBe(2)
    expect(r.compras).toEqual({ cantidad: 1, neto: 10000, iva: 1900, total: 11900 })
  })

  it('un mes sin nada da todo en cero y sin tipos', () => {
    expect(resumenDelMes([], [])).toEqual({
      porTipo: [],
      total: { cantidad: 0, neto: 0, exento: 0, iva: 0, total: 0 },
      queNoCuentan: 0,
      compras: { cantidad: 0, neto: 0, iva: 0, total: 0 },
    })
  })
})

// Hallazgo J de la revisión del 30-11: parado en un local, el débito era de
// ese local y el crédito del negocio entero, uno al lado del otro.
describe('el IVA del mes es del negocio entero', () => {
  const dos = [
    { id: 'centro', nombre: 'Centro' },
    { id: 'playa', nombre: 'Playa' },
  ] as never[]
  const enUnLocal = { alcance: 'una' as const, puedeElegir: true, puedeVerTodos: true, disponibles: dos }

  it('parado en un local, quien puede ver todos recibe el IVA del negocio entero', () => {
    expect(alcanceDelIva(enUnLocal)).toBe('negocio-desde-un-local')
  })

  it('mirando todos los locales, o con un solo local, ya es el negocio entero', () => {
    expect(alcanceDelIva({ ...enUnLocal, alcance: 'consolidado' })).toBe('negocio')
    expect(alcanceDelIva({ ...enUnLocal, disponibles: dos.slice(0, 1) })).toBe('negocio')
    expect(alcanceDelIva(null)).toBe('negocio')
  })

  it('quien está atado a un local no puede ver el IVA del negocio: no se le muestra uno a medias', () => {
    expect(alcanceDelIva({ ...enUnLocal, puedeElegir: false })).toBe('solo-el-local')
    expect(alcanceDelIva({ ...enUnLocal, puedeVerTodos: false })).toBe('solo-el-local')
  })

  it('débito, crédito y lo que queda salen de los mismos libros', () => {
    const compra: FilaLibroCompras = {
      fecha: '2026-10-03',
      numeroDocumento: 'F-1',
      rutProveedor: null,
      proveedor: 'Distribuidora',
      neto: 10000,
      iva: 1900,
      total: 11900,
      anulada: false,
    }
    const iva = ivaDelMes([fila({ tipoDte: 39, iva: 3800 }), fila({ tipoDte: 39, iva: 1900 })], [compra])
    expect([iva.debito, iva.credito, iva.queda]).toEqual([5700, 1900, 3800])
    expect(loQueQuedaDelIva(3800, clp)).toBe('Queda a pagar (débito menos crédito): $3.800')
    expect(loQueQuedaDelIva(-500, clp)).toBe('El crédito es mayor que el débito: quedan $500 a favor para el mes siguiente.')
  })
})
