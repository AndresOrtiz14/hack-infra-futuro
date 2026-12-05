import { describe, expect, it } from 'vitest'
import { avisosDelCierre } from './avisos-del-cierre'

describe('lo que no quedó anotado al cerrar se dice en pantalla (#76)', () => {
  it('trae los avisos del servidor tal cual', () => {
    const aviso = 'Lo que te llevaste ($10.000) no quedó anotado como retiro todavía. Quedó escrito en el cierre y se anota solo cuando abras la caja de nuevo.'
    expect(avisosDelCierre({ avisos: [aviso] })).toEqual([aviso])
  })

  it('un servidor de antes no manda avisos, y lo que no es texto no se muestra', () => {
    expect(avisosDelCierre({})).toEqual([])
    expect(avisosDelCierre(null)).toEqual([])
    expect(avisosDelCierre({ avisos: [3, '', '  ', null] })).toEqual([])
    expect(avisosDelCierre({ avisos: 'no es lista' })).toEqual([])
  })
})
