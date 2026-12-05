import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  ayudaDeClaveOlvidada,
  ayudaSiElEnlaceNoLlega,
  leerSiHayCorreo,
  POR_QUE_PUEDE_NO_LLEGAR,
  PEDIRSELA_AL_ADMINISTRADOR,
  QUE_HACER_SIN_CORREO,
  SI_ERES_TU_EL_ADMINISTRADOR,
  textoDeCorreoNoConfirmado,
} from './hay-correo'
import { CORREO_DE_SOPORTE } from './soporte'

describe('leerSiHayCorreo', () => {
  it('el servidor dice que NO hay correo y se le cree', () => {
    // Es el caso de don Claudio: la instalación no tiene servicio de correo, y
    // todo lo que prometa un mensaje que no sale es una mentira a la cara.
    expect(leerSiHayCorreo({ google: false, correo: false })).toBe('no')
  })

  it('el servidor dice que sí', () => {
    expect(leerSiHayCorreo({ google: true, correo: true })).toBe('si')
  })

  it('UN SERVIDOR VIEJO, que todavía no manda el campo, se comporta como siempre', () => {
    // Acá está el riesgo de hacerlo a la rápida con un `Boolean(r.correo)`: el
    // campo ausente pasaría por "no hay correo" y le escondería la única
    // salida a todos los negocios que sí lo tienen andando.
    expect(leerSiHayCorreo({ google: true })).toBe('si')
  })

  it('una respuesta que no se entiende tampoco esconde nada', () => {
    expect(leerSiHayCorreo(null)).toBe('si')
    expect(leerSiHayCorreo(undefined)).toBe('si')
    expect(leerSiHayCorreo('caído')).toBe('si')
    expect(leerSiHayCorreo({ correo: 'sí' })).toBe('si')
  })
})

describe('ayudaDeClaveOlvidada', () => {
  it('mientras no sabemos, NO se promete nada', () => {
    // Mostrar "Recupérala por correo" y sacarlo medio segundo después se
    // siente como que el sistema le quitó algo a la persona.
    expect(ayudaDeClaveOlvidada('preguntando')).toBe('nada-todavia')
  })

  it('con correo andando se ofrece el enlace de siempre', () => {
    expect(ayudaDeClaveOlvidada('si')).toBe('el-enlace-por-correo')
  })

  it('sin correo se le dice qué hacer, no se le deja la pantalla muda', () => {
    expect(ayudaDeClaveOlvidada('no')).toBe('pedirsela-al-administrador')
  })
})

describe('qué se le dice a quien se quedó sin el enlace de recuperar', () => {
  it('la salida de siempre es el administrador', () => {
    expect(QUE_HACER_SIN_CORREO).toContain(PEDIRSELA_AL_ADMINISTRADOR)
  })

  it('Y SI EL ADMINISTRADOR ERES TÚ, igual te queda una puerta', () => {
    // El negocio de don Claudio tiene dos usuarios y el administrador es él.
    // "Pídele a un administrador" lo manda a hablar solo: sin esta segunda
    // frase, el dueño que se queda afuera no tiene a quién recurrir.
    expect(QUE_HACER_SIN_CORREO).toContain(SI_ERES_TU_EL_ADMINISTRADOR)
    expect(SI_ERES_TU_EL_ADMINISTRADOR.toLowerCase()).toContain('escríbenos')
    // Y dice dónde: un "escríbenos" sin dirección no es una puerta (O6-RF3).
    expect(SI_ERES_TU_EL_ADMINISTRADOR).toContain(CORREO_DE_SOPORTE)
  })

  it('al DUEÑO no lo manda al administrador: su clave solo la cambia él (re-auditoría del 19-10)', () => {
    // El servidor no deja que otro administrador le cambie la clave al dueño.
    // Mandarlo al administrador lo dejaba en círculo.
    expect(SI_ERES_TU_EL_ADMINISTRADOR).toContain('dueño')
    expect(SI_ERES_TU_EL_ADMINISTRADOR).toContain('nadie de tu negocio puede cambiarte la clave')
  })
})

describe('si el enlace de recuperar no llega', () => {
  it('con correo, da la misma salida que la tarjeta sin correo, con las mismas palabras', () => {
    const ayuda = ayudaSiElEnlaceNoLlega('si')

    // Dice la regla, que no revela si el correo existe (auditoría 19-10).
    expect(ayuda).toBe(`¿Sigue sin llegar? ${POR_QUE_PUEDE_NO_LLEGAR} ${QUE_HACER_SIN_CORREO}`)
    // La dirección de ayuda, una sola vez.
    expect(ayuda?.split(CORREO_DE_SOPORTE)).toHaveLength(2)
  })

  it('sin correo no agrega nada: esa salida ya es la tarjeta entera, y no se repite', () => {
    expect(ayudaSiElEnlaceNoLlega('no')).toBeNull()
    expect(ayudaSiElEnlaceNoLlega('preguntando')).toBeNull()
  })
})

describe('textoDeCorreoNoConfirmado', () => {
  it('sin correo NO ofrece que se lo manden de nuevo ni manda a pedir una clave que nadie pidió', () => {
    // Quien llega acá venía de confirmar su dirección, no de cambiar su clave.
    const texto = textoDeCorreoNoConfirmado('no')
    expect(texto).not.toContain('mande de nuevo')
    expect(texto).not.toContain(PEDIRSELA_AL_ADMINISTRADOR)
    expect(texto).toContain('no manda correos')
  })

  it('con correo andando, el enlace nuevo lo pide la propia persona, no el administrador', () => {
    // El que más llega acá es el dueño, que ES el administrador: mandarlo a
    // pedírselo a otro lo deja sin salida (PRD del onboarding, O1-RF6).
    const texto = textoDeCorreoNoConfirmado('si')
    expect(texto).toContain('Mandar de nuevo')
    expect(texto).not.toContain('administrador')
  })

  it('siempre aclara que se puede trabajar igual', () => {
    for (const estado of ['preguntando', 'si', 'no'] as const) {
      expect(textoDeCorreoNoConfirmado(estado)).toContain('seguir usando el sistema igual')
    }
  })
})


/**
 * LO QUE PASA CUANDO EL SERVIDOR NO CONTESTA.
 *
 * El módulo guarda la respuesta a nivel de módulo, así que cada prueba lo pide
 * de nuevo con `vi.resetModules()` (el mismo patrón de `api/dte.test.ts`).
 */
describe('preguntarSiHayCorreo', () => {
  beforeEach(() => {
    vi.resetModules()
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  /** Un servidor que acepta la conexión y no contesta nunca. El caso malo de verdad. */
  function unServidorMudo() {
    const pedidos = vi.fn(() => new Promise<Response>(() => {}))
    vi.stubGlobal('fetch', pedidos)
    return pedidos
  }

  function unServidorQueContesta(cuerpo: unknown) {
    const pedidos = vi.fn(
      async () => ({ ok: true, json: async () => cuerpo }) as unknown as Response,
    )
    vi.stubGlobal('fetch', pedidos)
    return pedidos
  }

  it('SE RINDE en vez de dejar la pantalla colgada, y sigue como se seguía antes', async () => {
    // Sin tope, /olvide-mi-clave se queda en "Un segundo." los minutos que
    // aguante el navegador, justo a quien no puede entrar a su sistema.
    unServidorMudo()
    const { ESPERA_MAXIMA_MS, preguntarSiHayCorreo } = await import('./hay-correo')
    vi.useFakeTimers()

    const respuesta = preguntarSiHayCorreo()
    await vi.advanceTimersByTimeAsync(ESPERA_MAXIMA_MS)

    expect(await Promise.race([respuesta, Promise.resolve('SIGUE ESPERANDO')])).toBe('si')
  })

  it('si el servidor contesta a tiempo, manda lo que dijo el servidor', async () => {
    unServidorQueContesta({ google: false, correo: false })
    const { preguntarSiHayCorreo } = await import('./hay-correo')

    expect(await preguntarSiHayCorreo()).toBe('no')
  })

  it('NO PREGUNTA DOS VECES: la segunda pantalla ya sabe y no espera nada', async () => {
    // Quien está en el login (que ya preguntó) y toca el enlace de recuperar
    // no tiene por qué comerse la espera de nuevo con el dato ya sabido.
    const pedidos = unServidorQueContesta({ correo: false })
    const { preguntarSiHayCorreo, siHayCorreoYaSabido } = await import('./hay-correo')

    expect(siHayCorreoYaSabido()).toBeNull()
    expect(await preguntarSiHayCorreo()).toBe('no')
    expect(await preguntarSiHayCorreo()).toBe('no')

    expect(pedidos).toHaveBeenCalledTimes(1)
    expect(siHayCorreoYaSabido()).toBe('no')
  })

  it('si al mandar un correo el servidor dijo que no hay, el resto de la visita ya lo sabe', async () => {
    // Pedir de nuevo la confirmación contestó CORREO_NO_CONFIGURADO: ninguna
    // pantalla de después vuelve a ofrecer un correo, ni pregunta de nuevo.
    const pedidos = unServidorQueContesta({ correo: true })
    const { anotarQueNoHayCorreo, preguntarSiHayCorreo, siHayCorreoYaSabido } = await import('./hay-correo')

    anotarQueNoHayCorreo()

    expect(siHayCorreoYaSabido()).toBe('no')
    expect(await preguntarSiHayCorreo()).toBe('no')
    expect(pedidos).not.toHaveBeenCalled()
  })
})
