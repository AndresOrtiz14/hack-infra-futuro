import { describe, expect, it } from 'vitest'
import { sumarAviso, type ToastMsg } from './toast'

const aviso = (id: number, text: string, cambios: Partial<ToastMsg> = {}): ToastMsg => ({
  id,
  text,
  tone: 'error',
  ...cambios,
})

describe('sumar un aviso a los que están a la vista', () => {
  it('uno distinto se agrega abajo', () => {
    expect(sumarAviso([aviso(1, 'Uno')], aviso(2, 'Dos')).map((t) => t.id)).toEqual([1, 2])
  })

  it('EL MISMO RECHAZO NO SE APILA DOS VECES', () => {
    const conBoton = aviso(1, 'Tu negocio quedó en modo consulta', { accion: { texto: 'Activar plan', a: '/x' } })
    const deLaPantalla = aviso(2, 'Tu negocio quedó en modo consulta')
    expect(sumarAviso([conBoton], deLaPantalla)).toEqual([conBoton])
  })

  it('si el repetido trae el botón y el que estaba no, el que estaba se queda con el botón', () => {
    const accion = { texto: 'Activar plan', a: '/configuracion?pestana=plan' }
    const lista = sumarAviso([aviso(1, 'Sin plan')], aviso(2, 'Sin plan', { accion }))
    expect(lista).toEqual([aviso(1, 'Sin plan', { accion })])
  })

  it('el mismo texto con otro tono no es el mismo aviso', () => {
    expect(sumarAviso([aviso(1, 'Listo', { tone: 'ok' })], aviso(2, 'Listo')).length).toBe(2)
  })

  it('EL AVISO QUE DESHACE REEMPLAZA AL IGUAL: el botón tiene que devolver la última cuenta vaciada', () => {
    const primera = () => {}
    const segunda = () => {}
    const viejo = aviso(1, 'Cuenta vaciada', { tone: 'ok', accion: { texto: 'Deshacer', alTocar: primera } })
    const nuevo = aviso(2, 'Cuenta vaciada', { tone: 'ok', accion: { texto: 'Deshacer', alTocar: segunda } })
    expect(sumarAviso([viejo], nuevo)).toEqual([nuevo])
  })
})
