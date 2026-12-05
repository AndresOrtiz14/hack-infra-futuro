import { describe, expect, it } from 'vitest'
import { RespuestaConError, SinConexionError } from '../api/errores'
import {
  avisoSiYaHabiaSalido,
  cantidadDeCascos,
  intentoDeLaDevolucion,
  montoDeLaDevolucion,
  productosConCasco,
  seDevuelvenCascos,
} from './devolver-cascos'
import { intentoDespuesDelError } from './intento-de-guardado'

describe('devolver cascos sin compra (#31 de la lista del 29-11)', () => {
  it('solo ofrece los productos que tienen casco, y activos', () => {
    const productos = [
      { id: 'pan', nombre: 'Pan', activo: true, depositoEnvase: null },
      { id: 'cerveza', nombre: 'Cerveza 1 L', activo: true, depositoEnvase: 300 },
      { id: 'bebida', nombre: 'Bebida 2 L', activo: true, depositoEnvase: 500 },
      { id: 'vieja', nombre: 'Cerveza vieja', activo: false, depositoEnvase: 300 },
    ]
    expect(productosConCasco(productos).map((p) => p.id)).toEqual(['bebida', 'cerveza'])
  })

  it('6 cascos de $300 sacan $1.800', () => {
    expect(montoDeLaDevolucion(300, cantidadDeCascos('6'))).toBe(1800)
  })

  it('la cantidad es un entero de 1 a 999; lo demás no sirve', () => {
    expect(cantidadDeCascos(' 12 ')).toBe(12)
    for (const malo of ['', '0', '-1', '1,5', '1000', 'seis']) expect(cantidadDeCascos(malo)).toBeNull()
    expect(montoDeLaDevolucion(300, null)).toBe(0)
  })

  it('el botón sale solo con Envases encendido', () => {
    expect(seDevuelvenCascos(['ventas', 'envases_retornables'])).toBe(true)
    expect(seDevuelvenCascos(['ventas'])).toBe(false)
    expect(seDevuelvenCascos(undefined)).toBe(false)
  })
})

// Hallazgo C de la revisión del 30-11 y hallazgo 1.1 del ciclo del 01-12. La
// cajera devuelve 6 cascos de $300, se corta la respuesta, corrige a 4 y
// reintenta. Con clave nueva, el servidor anotaba otra devolución de $1.200:
// $3.000 en el kardex por una sola entrega.
describe('la clave de la devolución de cascos', () => {
  const seis = { cajaId: 'caja-1', productoId: 'cerveza', cantidad: 6 }

  it('el reintento con lo mismo lleva la misma clave: no paga dos veces', () => {
    const primero = intentoDeLaDevolucion(null, seis)
    expect(intentoDeLaDevolucion(primero, { ...seis })).toBe(primero)
  })

  it('tras un corte, corregir la cantidad o el producto conserva la clave', () => {
    const primero = intentoDeLaDevolucion(null, seis)
    const trasElCorte = intentoDespuesDelError(primero, new SinConexionError())
    expect(intentoDeLaDevolucion(trasElCorte, { ...seis, cantidad: 4 }).clave).toBe(primero.clave)
    expect(intentoDeLaDevolucion(trasElCorte, { ...seis, productoId: 'bebida' }).clave).toBe(primero.clave)
  })

  it('después de un rechazo del servidor, o de un éxito, la próxima es otra clave', () => {
    const primero = intentoDeLaDevolucion(null, seis)
    const trasElRechazo = intentoDespuesDelError(primero, new RespuestaConError('No hay turno abierto', 409, null))
    expect(intentoDeLaDevolucion(trasElRechazo, { ...seis, cantidad: 4 }).clave).not.toBe(primero.clave)
    // Tras el éxito la ventana deja el intento en null.
    expect(intentoDeLaDevolucion(null, seis).clave).not.toBe(primero.clave)
  })

  it('si el reintento con la clave vieja trae lo de la primera vez, lo dice claro', () => {
    expect(avisoSiYaHabiaSalido(montoDeLaDevolucion(300, 4), 1800, true)).toBe(
      'Ya habían salido $1.800 de garantía por esta devolución; no se sacó otra vez.',
    )
    expect(avisoSiYaHabiaSalido(1200, 1200, true)).toBeNull()
  })

  // Hallazgo 2.4 del ciclo del 01-12. El administrador sube el casco de $300 a
  // $350 con la ventana abierta: la pantalla calcula $1.800, el servidor paga
  // $2.100 en el primer envío. No había intento anterior, así que no puede
  // decir que "no se sacó": sí se sacó, y la cajera tiene que pagarle.
  it('en el primer envío no avisa "ya habían salido" aunque el monto cambie', () => {
    expect(avisoSiYaHabiaSalido(montoDeLaDevolucion(300, 6), 2100, false)).toBeNull()
  })
})
