import { describe, expect, it } from 'vitest'
import { focoAGuardar, focoParaDevolver } from './foco-del-modal'

interface Elemento {
  nombre: string
  isConnected: boolean
}
const buscador: Elemento = { nombre: 'buscador', isConnected: true }
const campoDelModal: Elemento = { nombre: 'campo del modal', isConnected: false }
const esDelModal = (el: Elemento) => el.nombre === 'campo del modal'

describe('focoParaDevolver', () => {
  it('devuelve el foco a quien lo tenía antes de abrir', () => {
    expect(focoParaDevolver(buscador, esDelModal)).toBe(buscador)
  })

  it('no se lo devuelve a un campo del propio modal (el del autoFocus), que ya no existe', () => {
    expect(focoParaDevolver(campoDelModal, esDelModal)).toBeNull()
  })

  it('no se lo devuelve a algo que salió de la página mientras el modal estaba abierto', () => {
    expect(focoParaDevolver<Elemento>({ nombre: 'fila borrada', isConnected: false }, esDelModal)).toBeNull()
  })

  it('sin nada guardado, nada', () => {
    expect(focoParaDevolver<Elemento>(null, esDelModal)).toBeNull()
  })
})

describe('focoAGuardar', () => {
  it('guarda el foco de ese momento al abrirse, antes que el autoFocus lo mueva', () => {
    expect(focoAGuardar(false, true, buscador, null)).toBe(buscador)
  })

  it('con el modal ya abierto no lo pisa: el foco actual es del modal', () => {
    expect(focoAGuardar(true, true, campoDelModal, buscador)).toBe(buscador)
  })
})
