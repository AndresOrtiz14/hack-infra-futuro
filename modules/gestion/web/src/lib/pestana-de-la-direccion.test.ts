import { describe, expect, it } from 'vitest'
import { pestanaDeLaDireccion } from './pestana-de-la-direccion'

const PESTANAS = ['negocio', 'modulos', 'plan', 'sii', 'apariencia'] as const

describe('la pestaña que pide la dirección', () => {
  it('LA VUELTA DE LA PASARELA ABRE LA PESTAÑA PLAN', () => {
    expect(pestanaDeLaDireccion('', '?pestana=plan&suscripcion=ok', PESTANAS, 'negocio')).toBe('plan')
  })

  it('el hash sigue funcionando, y manda sobre la búsqueda', () => {
    expect(pestanaDeLaDireccion('#sii', '', PESTANAS, 'negocio')).toBe('sii')
    expect(pestanaDeLaDireccion('#sii', '?pestana=plan', PESTANAS, 'negocio')).toBe('sii')
  })

  it('lo que no es una pestaña cae en la primera', () => {
    expect(pestanaDeLaDireccion('', '', PESTANAS, 'negocio')).toBe('negocio')
    expect(pestanaDeLaDireccion('#otra', '', PESTANAS, 'negocio')).toBe('negocio')
    expect(pestanaDeLaDireccion('', '?pestana=cualquiera', PESTANAS, 'negocio')).toBe('negocio')
  })
})
