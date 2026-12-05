import { describe, expect, it } from 'vitest'
import { RespuestaConError } from '../api/errores'
import { pideLaClaveDeLaPromo } from './promo-pide-clave'

describe('la promo de más de la mitad pide la clave (#29)', () => {
  it('con PROMOCION_PIDE_CLAVE devuelve lo que dice el servidor, para la ventana de la clave', () => {
    const mensaje = 'Esta promoción rebaja 100% del precio, más de la mitad: para guardarla hace falta la clave de un administrador.'
    const error = new RespuestaConError(mensaje, 409, { code: 'PROMOCION_PIDE_CLAVE', message: mensaje })

    expect(pideLaClaveDeLaPromo(error)).toBe(mensaje)
  })

  it('cualquier otro error se muestra como siempre', () => {
    expect(pideLaClaveDeLaPromo(new RespuestaConError('Esa no es una clave', 409, { code: 'CLAVE_INCORRECTA' }))).toBeNull()
    expect(pideLaClaveDeLaPromo(new Error('sin red'))).toBeNull()
    expect(pideLaClaveDeLaPromo(null)).toBeNull()
  })
})
