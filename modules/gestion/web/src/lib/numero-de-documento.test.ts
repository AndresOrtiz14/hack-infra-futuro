import { describe, expect, it } from 'vitest'
import { buscaPorNumero, numeroParaMostrar, numeroSuelto } from './numero-de-documento'

describe('El número de una venta en pantalla', () => {
  it('la boleta se nombra por el folio que le asignó fiscal, aunque el SII todavía no la acepte', () => {
    expect(numeroParaMostrar({ tipoDocumento: 'boleta', correlativo: 17, folio: null, folioAsignado: 90063 })).toBe(
      'N° 90063',
    )
  })

  it('si solo trae el folio de la aceptación, usa ese', () => {
    expect(numeroParaMostrar({ tipoDocumento: 'boleta', correlativo: 17, folio: 90062 })).toBe('N° 90062')
  })

  it('SIN FOLIO NO SE VE COMO UNA BOLETA: lo dice, con el número interno de referencia', () => {
    expect(numeroParaMostrar({ tipoDocumento: 'boleta', correlativo: 17, folio: null, folioAsignado: null })).toBe(
      'sin folio · ref. 17',
    )
  })

  it('y se sigue encontrando por ese número', () => {
    expect(buscaPorNumero({ tipoDocumento: 'boleta', correlativo: 17, folio: null, folioAsignado: null }, '17')).toBe(true)
  })

  it('el comprobante interno sigue con su número propio aunque traiga algo en folio', () => {
    const interno = { tipoDocumento: 'ticket', correlativo: 4, folio: 99, folioAsignado: 99 }
    // Al lado del nombre: "Comprobante interno N° 4", sin repetir "interno".
    expect(numeroParaMostrar(interno)).toBe('N° 4')
    // Solo, en una lista: el "Interno" es lo que lo distingue de la boleta 4.
    expect(numeroSuelto(interno)).toBe('Interno N° 4')
  })

  it('la boleta suelta es la misma que al lado del nombre', () => {
    expect(numeroSuelto({ tipoDocumento: 'boleta', correlativo: 17, folioAsignado: 90063 })).toBe('N° 90063')
  })
})

describe('Buscar una venta por su número', () => {
  const boleta = { tipoDocumento: 'boleta', correlativo: 17, folio: null, folioAsignado: 90063 }

  it('encuentra la boleta por el folio que trae el cliente en el papel', () => {
    expect(buscaPorNumero(boleta, '90063')).toBe(true)
    expect(buscaPorNumero(boleta, 'N° 90063')).toBe(true)
  })

  it('también por el número interno, que es el que se veía antes', () => {
    expect(buscaPorNumero(boleta, '17')).toBe(true)
  })

  it('el comprobante interno, con o sin prefijo', () => {
    const interno = { tipoDocumento: 'ticket', correlativo: 4, folio: null }
    expect(buscaPorNumero(interno, 'Interno N° 4')).toBe(true)
    expect(buscaPorNumero(interno, 'interno 4')).toBe(true)
    // El prefijo de antes del glosario, que quedó anotado en cuadernos.
    expect(buscaPorNumero(interno, 'ni4')).toBe(true)
    expect(buscaPorNumero(interno, 'NI° 4')).toBe(true)
  })

  it('no encuentra lo que no es su número', () => {
    expect(buscaPorNumero(boleta, '555')).toBe(false)
    expect(buscaPorNumero(boleta, '   ')).toBe(false)
  })
})
