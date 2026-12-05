import { describe, expect, it } from 'vitest'
import { RUBROS_DE_LA_VITRINA } from './landing'
import {
  crearYEntrar,
  cuerpoDelAlta,
  loQueFaltaParaCrear,
  puedeCrearElNegocio,
  rubroPedido,
  type FormularioDeAlta,
} from './registro'
import { TERMINOS_VERSION } from './version-de-los-terminos'

/** Un formulario completo y bien llenado, con la casilla marcada. */
const LLENO: FormularioDeAlta = {
  nombre: 'Minimarket Los Aromos',
  subdominio: 'losaromos',
  estadoDireccion: 'libre',
  rubro: 'almacen',
  email: 'rosa@losaromos.cl',
  tokenDeGoogle: null,
  password: 'clave-segura',
  password2: 'clave-segura',
  verClave: false,
  aceptaTerminos: true,
}

/**
 * LA CASILLA DE LOS TÉRMINOS (PRD del onboarding, O9-RF2 y O9-RF3).
 *
 * Custodiamos el certificado digital de cada negocio: que nadie haya aceptado
 * nada no es un detalle de forma.
 */
describe('la casilla de los términos y la privacidad', () => {
  it('NO deja crear el negocio sin marcarla, aunque todo lo demás esté bien', () => {
    const sinMarcar = { ...LLENO, aceptaTerminos: false }

    expect(puedeCrearElNegocio(sinMarcar)).toBe(false)
    expect(loQueFaltaParaCrear(sinMarcar)).toBe('terminos')
  })

  it('marcada, y con todo lo demás bien, sí deja', () => {
    expect(puedeCrearElNegocio(LLENO)).toBe(true)
    expect(loQueFaltaParaCrear(LLENO)).toBeNull()
  })

  it('marcarla no reemplaza a lo demás', () => {
    expect(puedeCrearElNegocio({ ...LLENO, nombre: '   ' })).toBe(false)
  })

  it('el alta lleva lo que contestó a las preguntas, y sin ellas no lleva nada', () => {
    expect(cuerpoDelAlta(LLENO, { fiado: true, caja: false }).respuestas).toEqual({ fiado: true, caja: false })
    expect(cuerpoDelAlta(LLENO)).not.toHaveProperty('respuestas')
  })

  it('la respuesta del captcha viaja solo si la hay (#141)', () => {
    expect(cuerpoDelAlta(LLENO, undefined, 'respuesta-de-cloudflare').captcha).toBe('respuesta-de-cloudflare')
    expect(cuerpoDelAlta(LLENO)).not.toHaveProperty('captcha')
    expect(cuerpoDelAlta(LLENO, undefined, null)).not.toHaveProperty('captcha')
  })

  it('el alta le cuenta al backend que aceptó, y QUÉ versión aceptó', () => {
    const cuerpo = cuerpoDelAlta(LLENO)

    expect(cuerpo.aceptaTerminos).toBe(true)
    expect(cuerpo.versionTerminos).toBe(TERMINOS_VERSION)
  })
})

describe('qué le falta al formulario para crear el negocio', () => {
  it('la dirección tiene que estar confirmada como libre, no solo escrita', () => {
    expect(loQueFaltaParaCrear({ ...LLENO, estadoDireccion: null })).toBe('direccion')
    expect(loQueFaltaParaCrear({ ...LLENO, estadoDireccion: 'tomado' })).toBe('direccion')
  })

  it('un correo al que le falta algo no pasa', () => {
    expect(loQueFaltaParaCrear({ ...LLENO, email: 'rosa@losaromos' })).toBe('correo')
    expect(loQueFaltaParaCrear({ ...LLENO, email: '' })).toBe('correo')
  })

  it('la clave corta, o repetida distinta, no pasa; mirándola, con una vez alcanza', () => {
    expect(loQueFaltaParaCrear({ ...LLENO, password: 'corta', password2: 'corta' })).toBe('clave')
    expect(loQueFaltaParaCrear({ ...LLENO, password2: 'clave-segurx' })).toBe('clave')
    expect(loQueFaltaParaCrear({ ...LLENO, password2: '', verClave: true })).toBeNull()
  })
})

describe('lo que viaja al crear el negocio', () => {
  it('va limpio, con el dueño como admin y la clave que eligió', () => {
    const cuerpo = cuerpoDelAlta({ ...LLENO, nombre: '  Los Aromos ', email: ' rosa@losaromos.cl ' })

    expect(cuerpo).toMatchObject({
      nombre: 'Los Aromos',
      subdominio: 'losaromos',
      rubro: 'almacen',
      plan: 'inicio',
      email: 'rosa@losaromos.cl',
      admin: { username: 'admin', password: 'clave-segura' },
    })
    expect(cuerpo).not.toHaveProperty('googleIdToken')
  })

  it('con Google, manda la credencial para que el servidor saque de ahí el correo', () => {
    expect(cuerpoDelAlta({ ...LLENO, tokenDeGoogle: 'token' }).googleIdToken).toBe('token')
  })
})

describe('el rubro que llega desde la vitrina', () => {
  it('cada rubro que ofrece la vitrina llega marcado al registro', () => {
    for (const rubro of RUBROS_DE_LA_VITRINA) {
      expect(rubroPedido(rubro.codigo)).toBe(rubro.codigo)
    }
  })

  it('un rubro que no existe se ignora: el parámetro lo escribe cualquiera', () => {
    expect(rubroPedido('ferreteria')).toBeNull()
    // Existe en el sistema, pero ya no se ofrece al registrarse.
    expect(rubroPedido('restaurant')).toBeNull()
    expect(rubroPedido('')).toBeNull()
    expect(rubroPedido(null)).toBeNull()
  })
})

/**
 * EL ALTA QUE SALE BIEN AUNQUE NO SE PUEDA ENTRAR SOLO (O10-RF5).
 *
 * Antes se veía igual que un alta fallida, y la persona volvía a intentar con
 * una dirección que ya era suya.
 */
describe('crear el negocio y entrar', () => {
  it('si las dos cosas salen bien, queda adentro', async () => {
    const resultado = await crearYEntrar({ crear: async () => undefined, entrar: async () => undefined })

    expect(resultado).toBe('adentro')
  })

  it('si se crea pero no puede entrar, el negocio quedó creado: NO es un error', async () => {
    const resultado = await crearYEntrar({
      crear: async () => undefined,
      entrar: async () => {
        throw new Error('Usuario o clave incorrectos')
      },
    })

    expect(resultado).toBe('creado_sin_entrar')
  })

  it('si no se pudo crear, es un error de verdad, y ni siquiera intenta entrar', async () => {
    let intentoEntrar = false

    await expect(
      crearYEntrar({
        crear: async () => {
          throw new Error('Esa dirección ya está en uso')
        },
        entrar: async () => {
          intentoEntrar = true
        },
      }),
    ).rejects.toThrow('Esa dirección ya está en uso')
    expect(intentoEntrar).toBe(false)
  })
})
