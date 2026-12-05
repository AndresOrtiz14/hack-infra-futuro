import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CaptureResult } from 'posthog-js'
import {
  alCambiarDeRuta,
  analiticaEncendida,
  anotarError,
  apagarAnaliticaParaPruebas,
  avisarErrorMostrado,
  capturar,
  capturarAgregado,
  capturarEmision,
  capturarNoEncontrado,
  cuandoLaPaginaTermine,
  ESPERA_MAXIMA_DESOCUPADO_MS,
  type VentanaQueCarga,
  configuracionDeAnalitica,
  detalleDelFallo,
  HOST_POR_DEFECTO,
  identificarPersona,
  iniciarAnalitica,
  limpiarEvento,
  limpiarMensajeDeExcepcion,
  limpiarRuta,
  medidorDeTecleo,
  MENSAJE_OCULTO,
  ocultarAtributo,
  olvidarPersona,
  opcionesDePosthog,
  pareceCodigo,
  pareceLector,
  propiedadesSeguras,
  rutaSinGrabacion,
  seguimientoDeVenta,
  SELECTOR_SIN_GRABAR,
  type ClienteDeAnalitica,
  type Evento,
  type PropiedadesDeEvento,
} from './analitica'
import { conDetalle } from '../api/error-con-detalle'
import { SinConexionError } from '../api/errores'
import { toast } from './toast'

/**
 * LA MEDICIÓN DE USO: que sin clave no exista, y que con clave no salga nada
 * que identifique a un cliente del negocio. PostHog se reemplaza por uno falso
 * que anota lo que le piden.
 */

type Falso = { [K in keyof ClienteDeAnalitica]: ReturnType<typeof vi.fn> }

function clienteFalso(): Falso {
  let id = 'anonimo-1'
  let estado = 'anonymous'
  return {
    init: vi.fn(),
    capture: vi.fn(),
    identify: vi.fn((nuevo: string) => {
      id = nuevo
      estado = 'identified'
    }),
    register: vi.fn(),
    reset: vi.fn(() => {
      id = 'anonimo-2'
      estado = 'anonymous'
    }),
    get_property: vi.fn((nombre: string) => (nombre === '$user_state' ? estado : undefined)),
    get_distinct_id: vi.fn(() => id),
    startSessionRecording: vi.fn(),
    stopSessionRecording: vi.fn(),
  }
}

async function prender(cliente: Falso = clienteFalso()): Promise<Falso> {
  const prendida = await iniciarAnalitica({ VITE_POSTHOG_KEY: 'phc_prueba' }, async () => ({
    default: cliente as unknown as ClienteDeAnalitica,
  }))
  expect(prendida).toBe(true)
  return cliente
}

/** Todo lo que el falso recibió, en un texto, para buscar lo que no puede estar. */
function todoLoMandado(cliente: Falso): string {
  return JSON.stringify(Object.values(cliente).map((f) => f.mock.calls))
}

function enLaPantalla(pathname: string, hostname = 'donclaudio.higestio.com', hash = '') {
  vi.stubGlobal('window', { location: { pathname, hostname, hash } })
}

beforeEach(() => apagarAnaliticaParaPruebas())
afterEach(() => {
  apagarAnaliticaParaPruebas()
  vi.unstubAllGlobals()
})

describe('sin clave, no existe', () => {
  it('sin clave, con la clave en blanco o en desarrollo, queda apagada', () => {
    expect(configuracionDeAnalitica({})).toBeNull()
    expect(configuracionDeAnalitica({ VITE_POSTHOG_KEY: '   ' })).toBeNull()
    expect(configuracionDeAnalitica({ VITE_POSTHOG_KEY: 'phc_x', DEV: true })).toBeNull()
  })

  it('con clave va a Estados Unidos, salvo que se diga otro host https', () => {
    expect(configuracionDeAnalitica({ VITE_POSTHOG_KEY: ' phc_x ' })).toEqual({ clave: 'phc_x', host: HOST_POR_DEFECTO })
    expect(configuracionDeAnalitica({ VITE_POSTHOG_KEY: 'phc_x', VITE_POSTHOG_HOST: 'https://m.higestio.com/' })).toEqual({
      clave: 'phc_x',
      host: 'https://m.higestio.com',
    })
    expect(configuracionDeAnalitica({ VITE_POSTHOG_KEY: 'phc_x', VITE_POSTHOG_HOST: 'http://raro.cl' })?.host).toBe(
      HOST_POR_DEFECTO,
    )
  })

  it('no baja la librería, no inicia nada, no pide nada a la red y las funciones no hacen nada', async () => {
    const red = vi.fn()
    vi.stubGlobal('fetch', red)
    const cargar = vi.fn()
    expect(await iniciarAnalitica({}, cargar)).toBe(false)
    expect(await iniciarAnalitica({ VITE_POSTHOG_KEY: 'phc_x', DEV: true }, cargar)).toBe(false)
    expect(cargar).not.toHaveBeenCalled()
    expect(analiticaEncendida()).toBe(false)

    const error = new Error('algo')
    expect(anotarError(error)).toBe(error)
    capturar('venta_iniciada')
    identificarPersona({ usuarioId: 'u-1', esAdmin: true })
    olvidarPersona()
    avisarErrorMostrado('No se pudo guardar')
    alCambiarDeRuta('/nueva-clave')
    toast('No se pudo guardar', 'error')
    expect(red).not.toHaveBeenCalled()
  })

  it('si la librería no se puede bajar (un bloqueador), sigue apagada sin romper nada', async () => {
    expect(
      await iniciarAnalitica({ VITE_POSTHOG_KEY: 'phc_x' }, () => Promise.reject(new Error('bloqueado'))),
    ).toBe(false)
    expect(analiticaEncendida()).toBe(false)
    expect(() => capturar('venta_iniciada')).not.toThrow()
  })
})

describe('con clave', () => {
  it('inicia PostHog con todo lo que tapa explícito', async () => {
    const cliente = await prender()
    expect(cliente.init).toHaveBeenCalledTimes(1)
    const [clave, opciones] = cliente.init.mock.calls[0]
    expect(clave).toBe('phc_prueba')
    expect(opciones).toMatchObject({
      api_host: 'https://us.i.posthog.com',
      person_profiles: 'identified_only',
      capture_pageview: 'history_change',
      capture_pageleave: true,
      mask_all_text: true,
      mask_all_element_attributes: true,
      enable_recording_console_log: false,
      session_recording: {
        maskAllInputs: true,
        maskTextSelector: '*',
        blockSelector: SELECTOR_SIN_GRABAR,
        recordHeaders: false,
        recordBody: false,
      },
    })
    expect(opciones.autocapture).toMatchObject({ capture_copied_text: false })
    expect(opciones.capture_exceptions).toMatchObject({ capture_console_errors: false })
    expect(opciones.capture_heatmaps).toBe(true)
  })

  it('en la dirección de un negocio, el negocio va con todo desde la pantalla de entrar', async () => {
    enLaPantalla('/login')
    const cliente = await prender()
    expect(cliente.register).toHaveBeenCalledWith({ negocio: 'donclaudio' })
    apagarAnaliticaParaPruebas()
    enLaPantalla('/', 'higestio.com')
    const enLaVitrina = await prender()
    expect(enLaVitrina.register).not.toHaveBeenCalled()
  })

  it('lo que se pidió mientras la librería se bajaba sale cuando termina', async () => {
    const cliente = clienteFalso()
    let soltar: (v: { default: ClienteDeAnalitica }) => void = () => {}
    const cargando = iniciarAnalitica(
      { VITE_POSTHOG_KEY: 'phc_x' },
      () => new Promise((listo) => (soltar = listo)),
    )
    capturar('registro_abierto', { plan: 'inicio' })
    expect(cliente.capture).not.toHaveBeenCalled()
    soltar({ default: cliente as unknown as ClienteDeAnalitica })
    await cargando
    expect(cliente.capture).toHaveBeenCalledWith('registro_abierto', { pantalla: '', plan: 'inicio' })
  })
})

describe('quién es: solo el id', () => {
  const laPersona = {
    usuarioId: '7c9e6679-7425-40de-944b-e07fc1f90ae7',
    esAdmin: true,
    correo: 'rosa.perez@micorreo.cl',
    username: 'rosa',
    nombre: 'Rosa Pérez',
    tenantId: 't-1',
    modulos: ['pos'],
  }

  it('identifica con el id del usuario y nada más, y registra negocio y plan aparte', async () => {
    enLaPantalla('/pos')
    const cliente = await prender()
    identificarPersona(laPersona, { plan: 'inicio', estadoDelPlan: 'activo', rubro: 'almacen', emiteConSii: true })
    expect(cliente.identify.mock.calls).toEqual([[laPersona.usuarioId]])
    expect(cliente.register).toHaveBeenCalledWith({
      negocio: 'donclaudio',
      es_admin: true,
      plan: 'inicio',
      estado_del_plan: 'activo',
      rubro: 'almacen',
      emite_sii: true,
    })
    const mandado = todoLoMandado(cliente)
    for (const dato of ['rosa.perez@micorreo.cl', 'Rosa', 'rosa', 't-1']) expect(mandado).not.toContain(`"${dato}`)
  })

  it('si en el mostrador entra otra persona, se olvida a la anterior antes de identificar', async () => {
    const cliente = await prender()
    identificarPersona({ usuarioId: 'u-1', esAdmin: false })
    identificarPersona({ usuarioId: 'u-1', esAdmin: false })
    expect(cliente.reset).not.toHaveBeenCalled()
    identificarPersona({ usuarioId: 'u-2', esAdmin: false })
    expect(cliente.reset).toHaveBeenCalledTimes(1)
    expect(cliente.identify).toHaveBeenLastCalledWith('u-2')
  })

  it('al cerrar la sesión se olvida a la persona', async () => {
    const cliente = await prender()
    olvidarPersona()
    expect(cliente.reset).toHaveBeenCalledTimes(1)
  })
})

describe('error_mostrado: pantalla, código y status, nunca el texto', () => {
  it('el error que llegó del servidor sale con su código y su status', async () => {
    enLaPantalla('/clientes/7c9e6679-7425-40de-944b-e07fc1f90ae7')
    const cliente = await prender()
    const texto = 'El cliente Juan Pérez (12.345.678-9) ya existe'
    anotarError(conDetalle(new Error(texto), 409, 'CLIENTE_DUPLICADO'))
    avisarErrorMostrado(texto)
    expect(cliente.capture).toHaveBeenCalledTimes(1)
    const [evento, propiedades] = cliente.capture.mock.calls[0]
    expect(evento).toBe('error_mostrado')
    expect(propiedades).toEqual({ pantalla: '/clientes/:id', codigo: 'CLIENTE_DUPLICADO', status: 409 })
    expect(Object.keys(propiedades).sort()).toEqual(['codigo', 'pantalla', 'status'])
    expect(todoLoMandado(cliente)).not.toMatch(/Juan|12\.345|7c9e6679/)
  })

  it('un error de la propia pantalla sale sin código', async () => {
    const cliente = await prender()
    avisarErrorMostrado('Ponle un nombre para que salga en el ticket')
    expect(cliente.capture).toHaveBeenCalledWith('error_mostrado', { pantalla: '', codigo: null, status: null })
  })

  it('sin conexión tiene nombre, y el error metido en otra frase igual se reconoce', async () => {
    const cliente = await prender()
    const sinRed = anotarError(new SinConexionError())
    avisarErrorMostrado(`No pudimos terminar de importar: ${sinRed.message} Lo que alcanzó a entrar quedó cargado.`)
    expect(cliente.capture).toHaveBeenCalledWith('error_mostrado', { pantalla: '', codigo: 'SIN_CONEXION', status: null })
  })

  it('el mismo error en el aviso y en la caja roja, al mismo tiempo, cuenta una vez', async () => {
    const cliente = await prender()
    toast('No se pudo guardar', 'error')
    avisarErrorMostrado('No se pudo guardar')
    toast('Guardado')
    expect(cliente.capture).toHaveBeenCalledTimes(1)
  })

  it('detalleDelFallo lee el status y el código pegados al error, o los que se anotaron', async () => {
    await prender()
    expect(detalleDelFallo(conDetalle(new Error('x'), 422, 'SIN_FOLIOS'))).toEqual({ codigo: 'SIN_FOLIOS', status: 422 })
    const pelado = anotarError(new Error('No existe la empresa "rosa"'), { codigo: 'EMPRESA_NO_EXISTE', status: 404 })
    expect(detalleDelFallo(pelado)).toEqual({ codigo: 'EMPRESA_NO_EXISTE', status: 404 })
    expect(detalleDelFallo('FALTA_ELEGIR_LOCAL')).toEqual({ codigo: 'FALTA_ELEGIR_LOCAL', status: null })
    expect(detalleDelFallo(null)).toEqual({ codigo: null, status: null })
  })
})

describe('las propiedades: palabras de lista cerrada y números', () => {
  it('un nombre, un correo, un RUT o un código de barras no pasan', () => {
    expect(
      propiedadesSeguras({
        nombre: 'Juan Pérez',
        correo: 'juan@x.cl',
        rut: '12345678-9',
        barra: '7801234567890',
        monto: Number.NaN,
        codigo: 'SIN_FOLIOS',
        pantalla: '/configuracion#sii',
        medio: 'efectivo',
        renglones: 3,
        lista: ['productos', 'Rosa Pérez'],
        nada: undefined,
      }),
    ).toEqual({
      nombre: MENSAJE_OCULTO,
      correo: MENSAJE_OCULTO,
      rut: MENSAJE_OCULTO,
      barra: MENSAJE_OCULTO,
      monto: null,
      codigo: 'SIN_FOLIOS',
      pantalla: '/configuracion#sii',
      medio: 'efectivo',
      renglones: 3,
      lista: ['productos', MENSAJE_OCULTO],
    })
  })
})

describe('las pantallas que no se graban', () => {
  it('recuperar la clave, confirmar el correo, la boleta pública y la pasarela de prueba', () => {
    for (const ruta of ['/nueva-clave', '/olvide-mi-clave', '/verificar-correo', '/boleta', '/boleta/abc', '/pago-simulado']) {
      expect(rutaSinGrabacion(ruta), ruta).toBe(true)
    }
    for (const ruta of ['/', '/pos', '/caja', '/login', '/configuracion', '/boletas']) {
      expect(rutaSinGrabacion(ruta), ruta).toBe(false)
    }
  })

  it('si la primera pantalla es una de esas, la grabación arranca apagada', () => {
    expect(opcionesDePosthog(HOST_POR_DEFECTO, '/nueva-clave').disable_session_recording).toBe(true)
    expect(opcionesDePosthog(HOST_POR_DEFECTO, '/pos').disable_session_recording).toBe(false)
  })

  it('al entrar a una se corta la grabación, y al salir se retoma', async () => {
    const cliente = await prender()
    alCambiarDeRuta('/pos')
    expect(cliente.startSessionRecording).not.toHaveBeenCalled()
    alCambiarDeRuta('/nueva-clave')
    expect(cliente.stopSessionRecording).toHaveBeenCalledTimes(1)
    alCambiarDeRuta('/login')
    alCambiarDeRuta('/pos')
    expect(cliente.startSessionRecording).toHaveBeenCalledTimes(1)
  })

  it('lo marcado, las imágenes, los archivos y los campos ocultos no se graban ni tapados', () => {
    expect(SELECTOR_SIN_GRABAR).toBe(
      '[data-analitica-ocultar], img:not([data-analitica-mostrar]), input[type="file"], input[type="hidden"]',
    )
  })

  /**
   * LAS PANTALLAS DELICADAS LLEVAN LA MARCA. Acá no se montan componentes, así
   * que se lee el código: si alguien saca la marca de una de estas, o agrega un
   * campo de clave en una pantalla sin marcar, esto se pone rojo.
   */
  const FUENTES: Record<string, string> = import.meta.glob('../**/*.tsx', {
    query: '?raw',
    import: 'default',
    eager: true,
  })
  const leer = (archivo: string) => FUENTES[`../${archivo}`] ?? ''
  const marcas = (archivo: string) => leer(archivo).split('data-analitica-ocultar').length - 1

  it.each([
    ['pages/Login.tsx', 1, 'la contraseña al entrar'],
    ['pages/Registro.tsx', 2, 'las dos contraseñas del alta'],
    ['pages/NuevaClave.tsx', 1, 'la clave nueva'],
    ['pages/OlvideMiClave.tsx', 1, 'pedir la clave nueva'],
    ['components/MiClaveModal.tsx', 1, 'cambiar la clave propia'],
    ['pages/Usuarios.tsx', 2, 'las claves de los usuarios'],
    ['components/PuestaEnMarchaFiscal.tsx', 1, 'el certificado del SII'],
    ['components/ConectarMaquina.tsx', 3, 'las credenciales de Mercado Pago y TUU'],
    ['pages/Caja.tsx', 2, 'la clave del administrador'],
  ])('%s tapa %i vez/veces: %s', (archivo, cuantas) => {
    expect(marcas(archivo)).toBeGreaterThanOrEqual(cuantas)
  })

  it('toda pantalla con un campo de clave tiene algo marcado', () => {
    const conClave = Object.entries(FUENTES).filter(
      ([archivo, codigo]) => !archivo.includes('.test.') && /type="password"|'password'\s*[}):]/.test(codigo),
    )
    // Que la búsqueda encuentre algo: si no, el test pasaría sin mirar nada.
    expect(conClave.length).toBeGreaterThanOrEqual(7)
    const sinMarca = conClave.filter(([, codigo]) => !codigo.includes('data-analitica-ocultar')).map(([archivo]) => archivo)
    expect(sinMarca).toEqual([])
  })
})

describe('la limpieza antes de mandar', () => {
  it('las direcciones salen sin lo de después del ? y con los ids tapados', () => {
    const evento = limpiarEvento({
      uuid: 'e1',
      event: '$pageview',
      properties: {
        $current_url: 'https://donclaudio.higestio.com/nueva-clave?t=LLAVE-SECRETA-123',
        $pathname: '/boleta/7c9e6679-7425-40de-944b-e07fc1f90ae7',
        $referrer: 'https://mail.google.com/mail/u/0/?q=rosa%40micorreo.cl#inbox',
        $elements: [{ tag_name: 'button', $el_text: 'Cobrar a Rosa' }],
        $heatmap_data: { 'https://donclaudio.higestio.com/clientes/12345678-9?x=1': [{ x: 1 }] },
        title: 'HiGestio',
      },
      $set_once: { $initial_current_url: 'https://higestio.com/verificar-correo?t=OTRA-LLAVE' },
    } as CaptureResult)
    const texto = JSON.stringify(evento)
    for (const secreto of ['LLAVE-SECRETA', 'rosa', 'Rosa', '7c9e6679', '12345678', 'OTRA-LLAVE']) {
      expect(texto, secreto).not.toContain(secreto)
    }
    expect(evento?.properties.$current_url).toBe('https://donclaudio.higestio.com/nueva-clave')
    expect(evento?.properties.$pathname).toBe('/boleta/:id')
    expect(evento?.properties.$referrer).toBe('https://mail.google.com/mail/u/:id/#inbox')
    expect(Object.keys(evento?.properties.$heatmap_data)).toEqual(['https://donclaudio.higestio.com/clientes/:id'])
  })

  it('la ruta conserva los nombres de pantalla y los archivos', () => {
    expect(limpiarRuta('/configuracion')).toBe('/configuracion')
    expect(limpiarRuta('/assets/index-B1x93kq2.js')).toBe('/assets/index-B1x93kq2.js')
    expect(limpiarRuta('/clientes/1234')).toBe('/clientes/:id')
    expect(limpiarRuta('/x/rosa%40micorreo.cl')).toBe('/x/:id')
  })

  it('el mensaje de los errores nuestros se tapa entero; el del navegador, sin datos', () => {
    expect(limpiarMensajeDeExcepcion('RespuestaConError', 'El cliente Juan Pérez debe $84.000')).toBe(MENSAJE_OCULTO)
    expect(limpiarMensajeDeExcepcion('Error', 'Rosa Pérez')).toBe(MENSAJE_OCULTO)
    expect(limpiarMensajeDeExcepcion('SyntaxError', `Unexpected token 'J', "Juan Pérez" is not valid JSON`)).toBe(
      `Unexpected token 'J', "…" is not valid JSON`,
    )
    expect(limpiarMensajeDeExcepcion('TypeError', "Cannot read properties of undefined (reading 'nombre')")).toBe(
      "Cannot read properties of undefined (reading 'nombre')",
    )
    const evento = limpiarEvento({
      uuid: 'e2',
      event: '$exception',
      properties: { $exception_list: [{ type: 'Error', value: 'No existe la empresa "rosa"' }] },
    } as CaptureResult)
    expect(evento?.properties.$exception_list[0].value).toBe(MENSAJE_OCULTO)
  })

  it('la grabación no se recorre entera, pero su dirección también se limpia', () => {
    const datos = [{ type: 2, data: { node: 'muy grande' } }]
    const evento = limpiarEvento({
      uuid: 'e3',
      event: '$snapshot',
      properties: { $snapshot_data: datos, $current_url: 'https://higestio.com/nueva-clave?t=LLAVE' },
    } as CaptureResult)
    expect(evento?.properties.$snapshot_data).toBe(datos)
    expect(evento?.properties.$current_url).toBe('https://higestio.com/nueva-clave')
  })

  it('en la grabación, los atributos que se leen se tapan y los que dibujan se quedan', () => {
    for (const nombre of ['title', 'aria-label', 'placeholder', 'alt', 'value', 'data-cliente']) {
      expect(ocultarAtributo(nombre, 'Quitar Pan Hallulla de Rosa'), nombre).toBe('***')
    }
    expect(ocultarAtributo('class', 'min-h-11 rounded-lg')).toBe('min-h-11 rounded-lg')
    expect(ocultarAtributo('style', 'width: 20px')).toBe('width: 20px')
    expect(ocultarAtributo('data-analitica-ocultar', 'true')).toBe('true')
    expect(ocultarAtributo('href', 'mailto:rosa@micorreo.cl')).toBe('mailto:')
    expect(ocultarAtributo('href', '/boleta/7c9e6679-7425-40de-944b-e07fc1f90ae7?x=1')).toBe('/boleta/:id')
    expect(ocultarAtributo('src', 'blob:https://higestio.com/2b1c')).toBe('blob:')
  })
})

describe('el embudo de la venta', () => {
  function seguir() {
    const enviados: Array<[Evento, PropiedadesDeEvento | undefined]> = []
    const reloj = { ms: 1_000_000 }
    const venta = seguimientoDeVenta(
      (evento, propiedades) => enviados.push([evento, propiedades]),
      () => reloj.ms,
    )
    const pasan = (segundos: number) => {
      reloj.ms += segundos * 1000
    }
    return { venta, enviados, pasan }
  }

  it('empieza, se cobra y sale; vaciarla después de cobrar no es cancelarla', () => {
    const { venta, enviados, pasan } = seguir()
    venta.cuenta(0)
    venta.cuenta(1)
    pasan(20)
    venta.cuenta(2)
    venta.cobrar({ medio_de_pago: 'efectivo', documento: 'boleta', cantidad_items: 2 })
    pasan(14)
    venta.completada()
    venta.cuenta(0)
    expect(enviados).toEqual([
      ['venta_iniciada', undefined],
      ['venta_cobrar', { medio_de_pago: 'efectivo', documento: 'boleta', cantidad_items: 2 }],
      ['venta_completada', { medio_de_pago: 'efectivo', documento: 'boleta', cantidad_items: 2, segundos: 34 }],
    ])
  })

  it('vaciarla sin cobrar es cancelarla, y dice en qué paso iba', () => {
    const { venta, enviados } = seguir()
    venta.cuenta(0)
    venta.cuenta(3)
    venta.cobrar({ medio_de_pago: 'tarjeta', documento: 'boleta', cantidad_items: 3 })
    venta.noSalio('MAQUINA_CANCELADO')
    venta.cuenta(0)
    expect(enviados.slice(2)).toEqual([
      ['venta_no_salio', { paso: 'cobro', codigo: 'MAQUINA_CANCELADO', status: null }],
      ['venta_cancelada', { paso: 'cobro', cantidad_items: 3, como: 'otro', segundos: 0 }],
    ])
  })

  it('dice si la vaciaron con el botón o le sacaron el último producto, y a los cuántos segundos', () => {
    const { venta, enviados, pasan } = seguir()
    venta.cuenta(0)
    venta.cuenta(1)
    pasan(8)
    venta.anotar('vaciar')
    venta.cuenta(0)
    venta.cuenta(2)
    // Sacar uno de dos no vacía la cuenta: lo anotado no se arrastra a la próxima.
    venta.anotar('quitar')
    venta.cuenta(1)
    pasan(5)
    venta.anotar('quitar')
    venta.cuenta(0)
    venta.cuenta(1)
    venta.cuenta(0)
    expect(enviados.filter(([e]) => e === 'venta_cancelada')).toEqual([
      ['venta_cancelada', { paso: 'cuenta', cantidad_items: 1, como: 'vaciar', segundos: 8 }],
      ['venta_cancelada', { paso: 'cuenta', cantidad_items: 1, como: 'quitar', segundos: 5 }],
      ['venta_cancelada', { paso: 'cuenta', cantidad_items: 1, como: 'otro', segundos: 0 }],
    ])
  })

  it('la cuenta guardada que vuelve al abrir no es una venta nueva; irse con ella armada es dejarla', () => {
    const { venta, enviados } = seguir()
    venta.cuenta(4)
    venta.dejar()
    expect(enviados).toEqual([['venta_abandonada', { paso: 'cuenta', cantidad_items: 4 }]])
  })

  it('si el servidor ya tenía la venta, lo que falló fue emitir: también es una boleta rechazada', () => {
    const { venta, enviados } = seguir()
    venta.cuenta(0)
    venta.cuenta(1)
    venta.cobrar({ medio_de_pago: 'efectivo', documento: 'boleta', cantidad_items: 1 })
    venta.noSalio(conDetalle(new Error('Sin folios para Juan'), 422, 'SIN_FOLIOS'), true)
    expect(enviados.slice(2)).toEqual([
      ['venta_no_salio', { paso: 'emitir', codigo: 'SIN_FOLIOS', status: 422 }],
      ['boleta_rechazada', { documento: 'boleta', codigo: 'SIN_FOLIOS', status: 422 }],
    ])
  })

  it('el folio del papel dice si la boleta salió', async () => {
    const cliente = await prender()
    capturarEmision('boleta', 1234)
    capturarEmision('factura', null)
    expect(cliente.capture.mock.calls).toEqual([
      ['boleta_emitida', { pantalla: '', documento: 'boleta' }],
      ['boleta_rechazada', { pantalla: '', documento: 'factura', codigo: 'SIN_FOLIO_AL_IMPRIMIR', status: null }],
    ])
  })
})

describe('cómo entra cada producto a la cuenta', () => {
  it('la pistola se reconoce por lo rápido que escribe, no por lo que escribe', () => {
    expect(pareceLector(13, 60)).toBe(true)
    expect(pareceLector(13, 1800)).toBe(false)
    // Un "pan" escrito rápido no es la pistola.
    expect(pareceLector(3, 10)).toBe(false)

    const reloj = { ms: 0 }
    const tecleo = medidorDeTecleo(() => reloj.ms)
    tecleo.cambio('', '7')
    reloj.ms += 40
    tecleo.cambio('780', '7802800')
    expect(tecleo.esLector(13)).toBe(true)
    tecleo.cambio('7802800', '')
    tecleo.cambio('', 'f')
    reloj.ms += 2000
    expect(tecleo.esLector(8)).toBe(false)
    // Sin nada escrito no hay a quién medir.
    expect(medidorDeTecleo(() => 0).esLector(13)).toBe(false)
  })

  it('un código es solo números', () => {
    expect(pareceCodigo('7802800716531')).toBe(true)
    expect(pareceCodigo(' 123456 ')).toBe(true)
    expect(pareceCodigo('coca cola 1.5')).toBe(false)
    expect(pareceCodigo('12345')).toBe(false)
  })

  it('lo que no se encontró sale sin lo que se escribió', async () => {
    const cliente = await prender()
    capturarNoEncontrado('enter', '7802800716531', true)
    capturarNoEncontrado('boton', 'Juan Pérez')
    capturarAgregado('codigo', true)
    capturarAgregado('mas_vendidos')
    expect(cliente.capture.mock.calls).toEqual([
      ['producto_no_encontrado', { pantalla: '', origen: 'enter', parece_codigo: true, lector: true }],
      ['producto_no_encontrado', { pantalla: '', origen: 'boton', parece_codigo: false, lector: false }],
      ['producto_agregado', { pantalla: '', via: 'codigo', lector: true }],
      ['producto_agregado', { pantalla: '', via: 'mas_vendidos', lector: false }],
    ])
    expect(todoLoMandado(cliente)).not.toMatch(/7802800|Juan/)
  })
})

describe('la medición espera a que la página termine', () => {
  function ventanaFalsa(readyState: DocumentReadyState, conIdle = true) {
    const alCargar: Array<() => void> = []
    const alDesocuparse: Array<{ fn: () => void; timeout: number }> = []
    const ventana: VentanaQueCarga = {
      document: { readyState },
      addEventListener: (_evento, fn) => void alCargar.push(fn),
      requestIdleCallback: conIdle ? (fn, { timeout }) => void alDesocuparse.push({ fn, timeout }) : undefined,
      setTimeout: (fn) => void alDesocuparse.push({ fn, timeout: 0 }),
    }
    return { ventana, alCargar, alDesocuparse }
  }
  const sigueEsperando = async (promesa: Promise<void>) => {
    let listo = false
    void promesa.then(() => (listo = true))
    await Promise.resolve()
    return !listo
  }

  it('mientras la página carga no prende: espera el load y después el primer rato libre', async () => {
    const { ventana, alCargar, alDesocuparse } = ventanaFalsa('loading')
    const espera = cuandoLaPaginaTermine(ventana)
    expect(await sigueEsperando(espera)).toBe(true)
    expect(alDesocuparse).toHaveLength(0)
    alCargar[0]()
    expect(alDesocuparse).toEqual([{ fn: expect.any(Function), timeout: ESPERA_MAXIMA_DESOCUPADO_MS }])
    expect(await sigueEsperando(espera)).toBe(true)
    alDesocuparse[0].fn()
    await espera
  })

  it('si la página ya cargó, espera solo el rato libre; sin requestIdleCallback (Safari), la vuelta siguiente', async () => {
    const conIdle = ventanaFalsa('complete')
    const espera = cuandoLaPaginaTermine(conIdle.ventana)
    expect(conIdle.alCargar).toHaveLength(0)
    conIdle.alDesocuparse[0].fn()
    await espera

    const sinIdle = ventanaFalsa('complete', false)
    const otra = cuandoLaPaginaTermine(sinIdle.ventana)
    expect(sinIdle.alDesocuparse).toEqual([{ fn: expect.any(Function), timeout: 0 }])
    sinIdle.alDesocuparse[0].fn()
    await otra
  })
})
