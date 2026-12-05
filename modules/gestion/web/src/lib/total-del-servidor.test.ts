import { describe, expect, it } from 'vitest'
import { revisarTotalDelServidor } from './total-del-servidor'

describe('revisarTotalDelServidor', () => {
  it('si calza, se cobra como siempre', () => {
    expect(revisarTotalDelServidor(1500, 1500, null)).toEqual({ tipo: 'calza' })
  })

  it('si la boleta va a salir por otro monto, se frena y se dice el verdadero', () => {
    expect(revisarTotalDelServidor(1980, 1500, null)).toEqual({
      tipo: 'avisar',
      mensaje: 'Las promociones cambiaron: esta venta queda en $1.500 y no en $1.980. Revisa el total y cobra de nuevo.',
    })
  })

  it('al cobrar de nuevo con el mismo total del servidor, se cobra ese', () => {
    expect(revisarTotalDelServidor(1980, 1500, 1500)).toEqual({ tipo: 'cobrar-el-del-servidor' })
  })

  it('si el servidor cambió otra vez, se vuelve a avisar', () => {
    expect(revisarTotalDelServidor(1980, 1200, 1500).tipo).toBe('avisar')
  })
})
