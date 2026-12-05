import { describe, expect, it } from 'vitest'
import { RespuestaConError } from '../api/errores'
import { autorizacionQuePideElEncargo, porcentajeDelMensaje } from './precio-del-encargo'

/** El 409 tal como llega del servidor, con su código. */
function rechazo(mensaje: string, code = 'DESCUENTO_SIN_AUTORIZAR'): RespuestaConError {
  return new RespuestaConError(mensaje, 409, { code, message: mensaje })
}

const catalogo: Record<string, number> = { torta: 10000, kuchen: 6000 }
const precioDe = (id: string) => catalogo[id]

const torta = { productoId: 'torta', descripcion: 'Torta de mil hojas', cantidad: '1', precioUnitario: '1' }
const kuchen = { productoId: 'kuchen', descripcion: 'Kuchen de nuez', cantidad: '2', precioUnitario: '6000' }

describe('el precio del encargo pasa por el tope (H5)', () => {
  it('lee el % del mensaje del servidor, con coma decimal', () => {
    expect(porcentajeDelMensaje('El descuento de 99,9% pasa el tope de 20%. Pide la clave de un administrador para darlo.')).toBe(99.9)
    expect(
      porcentajeDelMensaje(
        'El descuento de 35% pasa el tope de 20% y la autorización que trae no alcanza o ya se usó. Pide de nuevo la clave de un administrador.',
      ),
    ).toBe(35)
    expect(porcentajeDelMensaje('Otra cosa')).toBeNull()
  })

  it('con el 409 del tope pide la autorización por el % que exige el servidor, sobre el renglón rebajado', () => {
    const err = rechazo('El descuento de 99,9% pasa el tope de 20%. Pide la clave de un administrador para darlo.')
    expect(autorizacionQuePideElEncargo(err, [torta, kuchen], precioDe)).toEqual({
      porcentaje: 99.9,
      monto: 9999,
      sobre: 'Encargo: Torta de mil hojas',
    })
  })

  it('si el mensaje no trae el número, usa la cuenta contra el catálogo', () => {
    const err = rechazo('Descuento sin autorizar')
    expect(autorizacionQuePideElEncargo(err, [torta, kuchen], precioDe)?.porcentaje).toBe(100)
    const mitad = { ...kuchen, precioUnitario: '3000' }
    expect(autorizacionQuePideElEncargo(err, [mitad], precioDe)).toEqual({
      porcentaje: 50,
      monto: 6000,
      sobre: 'Encargo: Kuchen de nuez',
    })
  })

  it('si la pantalla no ve la rebaja (precio del cliente), nombra todo el encargo', () => {
    const err = rechazo('El descuento de 40% pasa el tope de 20%. Pide la clave de un administrador para darlo.')
    expect(autorizacionQuePideElEncargo(err, [kuchen], precioDe)).toEqual({
      porcentaje: 40,
      monto: 0,
      sobre: 'Encargo: Kuchen de nuez',
    })
  })

  it('otro error no pide clave', () => {
    expect(autorizacionQuePideElEncargo(rechazo('La caja está cerrada', 'CAJA_CERRADA'), [torta], precioDe)).toBeNull()
    expect(autorizacionQuePideElEncargo(new Error('sin red'), [torta], precioDe)).toBeNull()
  })
})
