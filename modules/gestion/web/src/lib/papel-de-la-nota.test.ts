import { describe, expect, it } from 'vitest'
import {
  comoSeDevolvio,
  papelDeLaNota,
  referenciaDeLaNota,
  sePuedeVerLaNota,
  type NotaParaElPapel,
} from './papel-de-la-nota'

const NOTA: NotaParaElPapel = {
  correlativo: 7,
  folio: 31,
  fecha: '2026-09-22T14:00:00.000Z',
  motivo: 'Devolvió el pan',
  codRef: 1,
  formaDevolucion: 'efectivo',
  lineas: [
    {
      descripcion: 'Pan batido',
      cantidad: 0.5,
      unidadMedida: 'kg',
      precioUnitario: 2000,
      precioUnitarioBruto: 2380,
      descuento: 0,
      subtotal: 1190,
    },
  ],
  totales: { total: 1190, netoGravado: 1000, exento: 0, iva: 190 },
}

describe('papelDeLaNota', () => {
  it('imprime la nota con su folio del SII y como nota de crédito electrónica', () => {
    const papel = papelDeLaNota(NOTA, { documentoDeOrigen: 'Boleta N° 42' })
    expect(papel.folio).toBe(31)
    expect(papel.tipoDte).toBe(61)
    expect(papel.total).toBe(1190)
    expect(papel.referencia).toBe('Anula Boleta N° 42')
  })

  it('el folio y el timbre de fiscal mandan sobre lo que traía la nota', () => {
    const papel = papelDeLaNota(NOTA, { folio: 99, tipoDte: 61, timbrePng: 'blob:timbre' })
    expect(papel.folio).toBe(99)
    expect(papel.timbrePng).toBe('blob:timbre')
  })

  it('el precio del papel es el de góndola (con IVA) y la cantidad va con su unidad', () => {
    const [linea] = papelDeLaNota(NOTA).lineas
    expect(linea.precioUnitario).toBe(2380)
    expect(linea.unidad).toBe('kg')
    expect(linea.total).toBe(1190)
  })

  it('sin folio todavía, no se lo inventa: el papel dirá que está pendiente', () => {
    const papel = papelDeLaNota({ ...NOTA, folio: null })
    expect(papel.folio).toBeNull()
    expect(papel.correlativo).toBe(7)
  })
})

describe('referenciaDeLaNota', () => {
  it('dice qué le hace a la venta según lo que se le informó al SII', () => {
    expect(referenciaDeLaNota(3, 'Boleta N° 42')).toBe('Corrige los montos de Boleta N° 42')
  })

  it('sin documento de origen conocido no imprime una frase colgada', () => {
    expect(referenciaDeLaNota(1, '')).toBeNull()
  })
})

describe('comoSeDevolvio', () => {
  it('lo dice en palabras del mostrador', () => {
    expect(comoSeDevolvio('efectivo')).toContain('efectivo')
    expect(comoSeDevolvio('tarjeta')).toContain('máquina')
    expect(comoSeDevolvio('a_favor')).toContain('a favor')
  })

  it('un backend anterior no lo manda: no se dice nada', () => {
    expect(comoSeDevolvio(undefined)).toBeNull()
  })
})

describe('sePuedeVerLaNota', () => {
  it('la que salió se puede abrir e imprimir, también la que el SII aceptó', () => {
    expect(sePuedeVerLaNota('emitida')).toBe(true)
    expect(sePuedeVerLaNota('congelada')).toBe(true)
  })

  it('el borrador descartado no: no existe ante el SII y no tiene papel', () => {
    // `onDescartar` lo deja en 'anulada'. Con "Ver" salía una hoja titulada
    // "NOTA DE CRÉDITO ELECTRÓNICA" con el folio en blanco.
    expect(sePuedeVerLaNota('anulada')).toBe(false)
  })

  it('la que el SII rechazó tampoco: no hay devolución que respaldar', () => {
    expect(sePuedeVerLaNota('rechazada')).toBe(false)
  })

  it('el borrador tiene sus propios botones, no este', () => {
    expect(sePuedeVerLaNota('borrador')).toBe(false)
  })
})

describe('el papel de la nota de débito (24-10-2026)', () => {
  it('sale con su nombre y el código 56, y la referencia a la venta', () => {
    const papel = papelDeLaNota(
      { correlativo: 3, folio: null, fecha: '2026-10-24T12:00:00Z', codRef: 3, lineas: [{ descripcion: 'Flete', cantidad: 1, precioUnitarioBruto: 5000, subtotal: 5000 }], totales: { total: 5000, netoGravado: 4202, iva: 798 } },
      { documentoDeOrigen: 'Factura N° 12', folio: 8, tipo: 'debito' },
    )
    expect(papel.tipoDocumento).toBe('nota de debito')
    expect(papel.tipoDte).toBe(56)
    expect(papel.folio).toBe(8)
    expect(papel.referencia).toBe('Corrige los montos de Factura N° 12')
    expect(papel.total).toBe(5000)
  })
})
