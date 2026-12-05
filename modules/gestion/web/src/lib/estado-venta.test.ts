import { describe, expect, it } from 'vitest'
import { avisoDeEmision, ESTADOS_VIGENTES, esVentaVigente, nombreDelDocumento, numeroDocumento, prefijoNumero } from './estado-venta'

/**
 * Cada tipo de documento numera por su cuenta, así que en la misma lista puede
 * haber una boleta N° 2 y un comprobante interno N° 2 que son documentos
 * distintos. El prefijo es lo único que los separa a la vista.
 */
describe('numeración por tipo de documento', () => {
  it('la boleta y la factura usan N°', () => {
    expect(prefijoNumero('boleta')).toBe('N°')
    expect(prefijoNumero('factura')).toBe('N°')
  })

  it('el comprobante interno usa Interno N°', () => {
    expect(prefijoNumero('ticket')).toBe('Interno N°')
  })

  it('el mismo número en tipos distintos se lee distinto', () => {
    // Es el caso que motivó la regla: dos filas con el número 2.
    expect(numeroDocumento('boleta', 2)).toBe('N° 2')
    expect(numeroDocumento('ticket', 2)).toBe('Interno N° 2')
    expect(numeroDocumento('boleta', 2)).not.toBe(numeroDocumento('ticket', 2))
  })

  it('un borrador todavía no tiene número', () => {
    expect(numeroDocumento('boleta', null)).toBe('')
  })

  it('un tipo desconocido se trata como tributario, no como interno', () => {
    // Ante la duda, NO marcarlo como comprobante interno: decir "Interno N°" sobre un
    // documento tributario es peor que decir "N°" sobre uno que no lo es.
    expect(prefijoNumero('lo-que-sea')).toBe('N°')
  })
})

describe('hoyLocal', () => {
  it('devuelve el día local, no el de UTC', async () => {
    const { hoyLocal } = await import('./format')
    const hoy = new Date()
    const esperado = `${hoy.getFullYear()}-${String(hoy.getMonth() + 1).padStart(2, '0')}-${String(hoy.getDate()).padStart(2, '0')}`

    expect(hoyLocal()).toBe(esperado)
    // En Chile (UTC-4/-3), después de las 20:00 el día UTC ya avanzó: si se
    // usara `toISOString()`, el gasto de la noche caería en el día siguiente.
    expect(hoyLocal()).toMatch(/^\d{4}-\d{2}-\d{2}$/)
  })
})

/**
 * CÓMO SE LLAMA CADA DOCUMENTO. Tres pantallas lo resolvían a mano con
 * "factura, o si no boleta", así que el comprobante interno —que no es un
 * documento tributario— salía como "Boleta" en la lista de notas y en el aviso
 * de Mis ventas.
 */
describe('el nombre del documento', () => {
  it('cada tipo con su nombre, y el interno nunca como boleta', () => {
    expect(nombreDelDocumento('boleta')).toBe('Boleta')
    expect(nombreDelDocumento('factura')).toBe('Factura')
    expect(nombreDelDocumento('ticket')).toBe('Comprobante interno')
  })

  it('el aviso concuerda en género con el nombre', () => {
    // "Comprobante interno emitida" se lee como un error del sistema.
    expect(avisoDeEmision('boleta')).toBe('Boleta emitida')
    expect(avisoDeEmision('factura')).toBe('Factura emitida')
    expect(avisoDeEmision('ticket')).toBe('Comprobante interno emitido')
  })
})

describe('los estados en que la venta cuenta', () => {
  it('la lista y el predicado dicen lo mismo', () => {
    expect([...ESTADOS_VIGENTES]).toEqual(['emitida', 'congelada'])
    for (const e of ESTADOS_VIGENTES) expect(esVentaVigente(e)).toBe(true)
    expect(esVentaVigente('borrador')).toBe(false)
    expect(esVentaVigente('anulada')).toBe(false)
  })
})
