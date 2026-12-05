import { describe, expect, it } from 'vitest'
import { armarContextoDeAyuda } from './contexto-de-ayuda'

describe('lo que el correo de ayuda cuenta de dónde estaba la persona', () => {
  it('junta el negocio, la dirección, la pantalla y el usuario', () => {
    expect(
      armarContextoDeAyuda({
        negocio: 'Los Aromos',
        subdominioDeLaDireccion: 'losaromos',
        pantalla: '/inventario',
        usuario: 'rosa@losaromos.cl',
      }),
    ).toEqual({
      negocio: 'Los Aromos',
      subdominio: 'losaromos',
      pantalla: '/inventario',
      usuario: 'rosa@losaromos.cl',
    })
  })

  it('la dirección de la barra manda sobre la recordada, que puede ser de otro negocio', () => {
    const contexto = armarContextoDeAyuda({
      subdominioDeLaDireccion: 'losaromos',
      subdominioRecordado: 'elsol',
    })

    expect(contexto.subdominio).toBe('losaromos')
  })

  it('sin subdominio en la barra (el dominio pelado), usa el último negocio con que se entró', () => {
    const contexto = armarContextoDeAyuda({ subdominioDeLaDireccion: null, subdominioRecordado: 'elsol' })

    expect(contexto.subdominio).toBe('elsol')
  })

  it('lo vacío no va: un "Negocio:" sin nada al lado se lee como un error', () => {
    expect(armarContextoDeAyuda({ negocio: '  ', usuario: null, pantalla: '' })).toEqual({
      negocio: undefined,
      subdominio: undefined,
      pantalla: undefined,
      usuario: undefined,
    })
  })
})
