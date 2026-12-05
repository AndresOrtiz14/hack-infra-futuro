import { describe, expect, it } from 'vitest'
import { ErrorDelSistemaError, RespuestaConError, SinConexionError, TiempoAgotadoError } from '../../api/errores'
import {
  AVISO_FACTURA_SIN_INTERNET,
  AVISO_FIADO_SIN_INTERNET,
  avisoDeLasQueEsperan,
  avisoDelDescuentoSinInternet,
  comoCobrar,
  loQueFaltaParaCerrar,
  textoDeLaConexion,
  trasElErrorAlMandar,
} from './sin-internet'

/* QUÉ SE PUEDE HACER SIN INTERNET Y QUÉ NO (30-10-2026). */

describe('al apretar Cobrar', () => {
  it('con internet se manda', () => {
    expect(comoCobrar({ enLinea: true, medio: 'efectivo', tipoDocumento: 'boleta' })).toEqual({ tipo: 'mandar' })
    expect(comoCobrar({ enLinea: true, medio: 'fiado', tipoDocumento: 'factura' })).toEqual({ tipo: 'mandar' })
  })

  it('sin internet la boleta y el comprobante van a la cola, con cualquier medio que no sea fiado', () => {
    for (const medio of ['efectivo', 'debito', 'credito'] as const) {
      expect(comoCobrar({ enLinea: false, medio, tipoDocumento: 'boleta' })).toEqual({ tipo: 'guardar' })
    }
    expect(comoCobrar({ enLinea: false, medio: 'efectivo', tipoDocumento: 'ticket' })).toEqual({ tipo: 'guardar' })
  })

  it('sin internet no se fía ni se factura, y se dice por qué', () => {
    expect(comoCobrar({ enLinea: false, medio: 'fiado', tipoDocumento: 'boleta' })).toEqual({ tipo: 'no', aviso: AVISO_FIADO_SIN_INTERNET })
    expect(comoCobrar({ enLinea: false, medio: 'efectivo', tipoDocumento: 'factura' })).toEqual({ tipo: 'no', aviso: AVISO_FACTURA_SIN_INTERNET })
    expect(AVISO_FIADO_SIN_INTERNET).toMatch(/^Sin internet no se puede fiar/)
    expect(avisoDelDescuentoSinInternet(10)).toMatch(/sobre el 10%/)
  })
})

describe('se mandó y no salió', () => {
  const boleta = { medio: 'efectivo' as const, tipoDocumento: 'boleta' as const }
  it('si no se supo (red, tiempo, servidor caído) va a la cola con la misma clave', () => {
    expect(trasElErrorAlMandar(new SinConexionError(), boleta)).toBe('guardar')
    expect(trasElErrorAlMandar(new TiempoAgotadoError(), boleta)).toBe('guardar')
    expect(trasElErrorAlMandar(new ErrorDelSistemaError(503), boleta)).toBe('guardar')
  })
  it('un no del servidor (4xx) se muestra, no se guarda', () => {
    expect(trasElErrorAlMandar(new RespuestaConError('El producto no existe', 404, null), boleta)).toBe('mostrar')
    expect(trasElErrorAlMandar(new RespuestaConError('Los pagos no cuadran', 409, null), boleta)).toBe('mostrar')
  })
  it('fiado y factura nunca van a la cola', () => {
    expect(trasElErrorAlMandar(new SinConexionError(), { medio: 'fiado', tipoDocumento: 'boleta' })).toBe('mostrar')
    expect(trasElErrorAlMandar(new TiempoAgotadoError(), { medio: 'debito', tipoDocumento: 'factura' })).toBe('mostrar')
  })
})

describe('lo que se ve', () => {
  it('la cabecera', () => {
    expect(textoDeLaConexion({ enLinea: false, porSubir: 2, conProblema: 0 })).toEqual({ texto: 'Sin internet · 2 ventas por subir', tono: 'alerta' })
    expect(textoDeLaConexion({ enLinea: false, porSubir: 1, conProblema: 0 }).texto).toBe('Sin internet · 1 venta por subir')
    expect(textoDeLaConexion({ enLinea: false, porSubir: 0, conProblema: 0 }).texto).toBe('Sin internet')
    expect(textoDeLaConexion({ enLinea: true, porSubir: 2, conProblema: 0 })).toEqual({ texto: '2 por subir', tono: 'alerta' })
    expect(textoDeLaConexion({ enLinea: true, porSubir: 0, conProblema: 1 })).toEqual({ texto: '1 venta con problema', tono: 'error' })
    // La que no se pudo guardar en el computador va primero y en rojo: cerrar el programa la pierde (C5).
    expect(textoDeLaConexion({ enLinea: false, porSubir: 2, conProblema: 0, sinGuardar: 1 })).toEqual({
      texto: '1 venta sin guardar · no cierres el programa',
      tono: 'error',
    })
    expect(textoDeLaConexion({ enLinea: true, porSubir: 0, conProblema: 0 })).toEqual({ texto: 'En línea', tono: 'ok' })
  })

  it('el aviso del historial', () => {
    expect(avisoDeLasQueEsperan({ enLinea: false, porSubir: 2 })).toEqual({
      fuerte: '2 ventas esperan internet.',
      resto: 'Se suben solas apenas vuelva la conexión.',
    })
    expect(avisoDeLasQueEsperan({ enLinea: false, porSubir: 1 })?.fuerte).toBe('1 venta espera internet.')
    expect(avisoDeLasQueEsperan({ enLinea: true, porSubir: 0 })).toBeNull()
  })

  it('cerrar la caja exige internet y la cola vacía', () => {
    expect(loQueFaltaParaCerrar({ enLinea: false, porSubir: 0, conProblema: 0 })).toMatch(/necesita internet/)
    expect(loQueFaltaParaCerrar({ enLinea: true, porSubir: 3, conProblema: 0 })).toBe('Sube las 3 ventas antes de cerrar.')
    expect(loQueFaltaParaCerrar({ enLinea: true, porSubir: 1, conProblema: 0 })).toBe('Sube la venta que falta antes de cerrar.')
    expect(loQueFaltaParaCerrar({ enLinea: true, porSubir: 0, conProblema: 1 })).toMatch(/Historial/)
    expect(loQueFaltaParaCerrar({ enLinea: true, porSubir: 0, conProblema: 0 })).toBeNull()
  })
})
