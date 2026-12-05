/**
 * VER DÓNDE SE TRABA LA GENTE, SIN VER LO QUE ESCRIBE.
 *
 * Mide con PostHog (en su nube de Estados Unidos) qué pantallas se abren, en qué paso
 * de un trámite se queda la persona, qué errores le salen, dónde toca varias
 * veces sin que pase nada, y graba la sesión para mirarla después. Todo vive
 * en este archivo: el resto del sistema solo llama a las funciones chicas de
 * abajo (`capturar`, `avisarErrorMostrado`, `useSeguimientoDeVenta`...).
 *
 * LO QUE NUNCA SALE DEL NAVEGADOR. El sistema se usa en un mostrador, con
 * clientes al frente: en pantalla hay nombres, RUT, montos y productos. Por
 * eso:
 *
 * - La grabación tapa TODO el texto y todo lo que se escribe, oculta las
 *   imágenes (la foto del voucher, el timbre) y los atributos que pueden traer
 *   nombres (`title`, `aria-label`, `placeholder`...). Las pantallas de claves,
 *   del certificado del SII, de las credenciales de las máquinas y la clave del
 *   administrador no se graban: quedan como un rectángulo vacío
 *   (`data-analitica-ocultar`), y las de recuperar la clave ni siquiera eso.
 * - Los clics automáticos no llevan el texto ni los atributos del botón.
 * - Las direcciones viajan sin lo que va después del `?` (el enlace de la clave
 *   nueva lleva su llave ahí) y con los identificadores cambiados por `:id`.
 * - Los eventos propios llevan solo palabras de una lista cerrada y números que
 *   no son de un cliente (cuántos renglones, qué medio de pago). Nunca un
 *   nombre, un RUT, un monto o algo que la persona escribió.
 * - A la persona se la reconoce solo por el id de su usuario, nunca por su
 *   nombre ni su correo.
 *
 * SIN CLAVE NO HAY NADA. Sin `VITE_POSTHOG_KEY` (los tests, el desarrollo en
 * la máquina, cualquier instalación que no la configure) ni siquiera se baja
 * la librería: ninguna llamada sale y todas las funciones de acá no hacen nada.
 */
import { useEffect, useLayoutEffect, useRef } from 'react'
import type { CaptureResult, PostHogConfig } from 'posthog-js'

/** La nube de PostHog en Estados Unidos, donde quedó el proyecto de Gestio. */
export const HOST_POR_DEFECTO = 'https://us.i.posthog.com'

/** El atributo que saca un pedazo de pantalla de la grabación. */
export const ATRIBUTO_OCULTAR = 'data-analitica-ocultar'

/**
 * LO QUE LA GRABACIÓN NO GUARDA, ni siquiera tapado: queda un rectángulo del
 * mismo tamaño. Las imágenes van todas (el logo del negocio también: perderlo
 * no cuesta nada, y una foto de producto o del voucher sí); la que se quiera
 * ver se marca con `data-analitica-mostrar`. Los campos de archivo y los
 * ocultos van porque la grabación guarda su contenido sin taparlo.
 */
export const SELECTOR_SIN_GRABAR = [
  `[${ATRIBUTO_OCULTAR}]`,
  'img:not([data-analitica-mostrar])',
  'input[type="file"]',
  'input[type="hidden"]',
].join(', ')

/**
 * LAS PANTALLAS QUE NO SE GRABAN NUNCA, por dirección. Son las de recuperar
 * la clave (la nueva se escribe ahí, y la llave del correo viaja en la
 * dirección), la del correo confirmado, la boleta pública que abre el
 * comprador y la pasarela de prueba.
 */
const RUTAS_SIN_GRABAR = [
  /^\/nueva-clave\/?$/,
  /^\/olvide-mi-clave\/?$/,
  /^\/verificar-correo\/?$/,
  /^\/boleta(\/|$)/,
  /^\/pago-simulado\/?$/,
]

export function rutaSinGrabacion(ruta: string): boolean {
  return RUTAS_SIN_GRABAR.some((patron) => patron.test(ruta))
}

// ---------------------------------------------------------------------------
// Configuración
// ---------------------------------------------------------------------------

export interface ConfiguracionDeAnalitica {
  clave: string
  host: string
}

/** Lo que se lee de las variables de Vite. */
export interface VariablesDeAnalitica {
  VITE_POSTHOG_KEY?: string
  VITE_POSTHOG_HOST?: string
  DEV?: boolean
}

/**
 * SI SE MIDE, Y DÓNDE. `null` es apagado: sin clave, o en desarrollo (lo que
 * hace el programador en su máquina no es uso del sistema).
 */
export function configuracionDeAnalitica(env: VariablesDeAnalitica): ConfiguracionDeAnalitica | null {
  if (env.DEV) return null
  const clave = (env.VITE_POSTHOG_KEY ?? '').trim()
  if (clave === '') return null
  const host = (env.VITE_POSTHOG_HOST ?? '').trim().replace(/\/+$/, '')
  return { clave, host: /^https:\/\//.test(host) ? host : HOST_POR_DEFECTO }
}

/**
 * LA CONFIGURACIÓN DE POSTHOG, toda acá para que se lea de una vez qué se
 * prende y qué no. Cada opción que tapa algo va explícita, aunque sea el valor
 * por defecto: así no depende de lo que alguien marque en el panel de PostHog.
 */
export function opcionesDePosthog(host: string, rutaInicial = ''): Partial<PostHogConfig> {
  return {
    api_host: host,
    // Las reglas por defecto de esa fecha: entre otras, no cuenta como "clics
    // de rabia" los toques seguidos en los botones de más y menos, que en el
    // mostrador son lo normal.
    defaults: '2026-05-30',
    // Sin perfil de persona hasta que entra con su usuario: la vitrina y el
    // comprador que abre su boleta no crean a nadie.
    person_profiles: 'identified_only',
    // Una vista cada vez que cambia la pantalla, sin tocar el ruteo.
    capture_pageview: 'history_change',
    capture_pageleave: true,
    // Los clics llegan sin el texto del botón ni sus atributos.
    autocapture: {
      capture_copied_text: false,
      css_selector_ignorelist: ['.ph-no-autocapture', '[data-ph-no-autocapture]', `[${ATRIBUTO_OCULTAR}]`],
    },
    rageclick: { css_selector_ignorelist: ['.ph-no-rageclick', '.ph-no-capture', `[${ATRIBUTO_OCULTAR}]`] },
    capture_dead_clicks: { css_selector_ignorelist: ['.ph-no-deadclick', '.ph-no-capture', `[${ATRIBUTO_OCULTAR}]`] },
    // El mapa de calor: dónde toca la persona en cada pantalla, como puntos
    // sobre la página. Lleva la posición y la dirección (limpia), nunca el texto.
    capture_heatmaps: true,
    mask_all_text: true,
    mask_all_element_attributes: true,
    mask_personal_data_properties: true,
    // Los errores de programación que nadie atrapó. Los de la consola no: ahí
    // se escribe cualquier cosa.
    capture_exceptions: {
      capture_unhandled_errors: true,
      capture_unhandled_rejections: true,
      capture_console_errors: false,
    },
    disable_session_recording: rutaSinGrabacion(rutaInicial),
    session_recording: {
      maskAllInputs: true,
      maskTextSelector: '*',
      blockSelector: SELECTOR_SIN_GRABAR,
      maskAttributeFn: ocultarAtributo,
      // Las direcciones de la grabación (la página y los pedidos) pasan por la
      // misma limpieza, y sin cabeceras ni cuerpos: ahí van la sesión y los datos.
      maskCapturedNetworkRequestFn: (pedido) => ({
        ...pedido,
        name: limpiarDireccion(pedido.name),
        requestHeaders: undefined,
        responseHeaders: undefined,
        requestBody: undefined,
        responseBody: undefined,
      }),
      recordHeaders: false,
      recordBody: false,
      captureCanvas: { recordCanvas: false },
      captureJsonLd: false,
    },
    enable_recording_console_log: false,
    before_send: limpiarEvento,
    // Lo que PostHog ofrece y acá no se usa: no se baja ni se pregunta.
    disable_surveys: true,
    disable_product_tours: true,
    disable_conversations: true,
    disable_web_experiments: true,
    advanced_disable_feature_flags: true,
  }
}

// ---------------------------------------------------------------------------
// La limpieza: funciones puras, probadas en analitica.test.ts
// ---------------------------------------------------------------------------

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** Un tramo de la dirección que identifica a alguien o algo: un id, un RUT, un correo, una llave. */
function esIdentificador(tramo: string): boolean {
  // Un archivo (`index-B1x9.js`) no: el error de programación necesita saber cuál.
  if (/\.[a-z][a-z0-9]{0,4}$/i.test(tramo) && !tramo.includes('@')) return false
  return (
    UUID.test(tramo) ||
    /^\d+$/.test(tramo) ||
    /\d{4,}/.test(tramo) ||
    /^[A-Za-z0-9_-]{20,}$/.test(tramo) ||
    tramo.includes('@')
  )
}

/** `/boleta/3f2a…` es `/boleta/:id`; `/clientes/12345678-9` es `/clientes/:id`. */
export function limpiarRuta(ruta: string): string {
  const tramos = ruta.split('/')
  return tramos
    .map((tramo, i) => {
      if (tramo === '' || tramo === ':id') return tramo
      if (tramos[i - 1] === 'boleta') return ':id'
      let leido = tramo
      try {
        leido = decodeURIComponent(tramo)
      } catch {
        /* mal escrito: se mira tal cual */
      }
      return esIdentificador(leido) ? ':id' : tramo
    })
    .join('/')
}

/** El `#sii` de las pestañas de Configuración se queda; cualquier otra cosa, no. */
function hashSeguro(hash: string): string {
  return /^#[a-z][a-z0-9-]{0,30}$/i.test(hash) ? hash : ''
}

/** Una dirección completa, sin lo que va después del `?` y con los ids tapados. */
export function limpiarUrl(valor: string): string {
  let url: URL
  try {
    url = new URL(valor)
  } catch {
    return limpiarRuta(valor.split(/[?#]/)[0])
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return url.protocol
  return url.origin + limpiarRuta(url.pathname) + hashSeguro(url.hash)
}

/**
 * Cualquier dirección que aparezca en la pantalla: completa, relativa, un
 * `mailto:` (que lleva un correo) o un `blob:` (la foto del voucher).
 */
export function limpiarDireccion(valor: string | undefined): string {
  if (typeof valor !== 'string') return ''
  const v = valor.trim()
  if (/^https?:\/\//i.test(v)) return limpiarUrl(v)
  if (v.startsWith('#')) return hashSeguro(v) || '#'
  const esquema = /^([a-z][a-z0-9+.-]*):/i.exec(v)
  if (esquema) return `${esquema[1]}:`
  return limpiarRuta(v.split(/[?#]/)[0])
}

/** Los atributos que llevan texto para leer: pueden traer el nombre de un cliente o de un producto. */
const ATRIBUTOS_CON_TEXTO = new Set([
  'title',
  'alt',
  'aria-label',
  'aria-description',
  'aria-valuetext',
  'aria-placeholder',
  'aria-roledescription',
  'placeholder',
  'value',
  'label',
  'download',
  'content',
  'srcset',
])
const ATRIBUTOS_CON_DIRECCION = new Set(['href', 'src', 'action', 'formaction', 'poster', 'xlink:href', 'cite'])

/**
 * QUÉ SE GUARDA DE CADA ATRIBUTO EN LA GRABACIÓN. La clase y el estilo, sí:
 * sin ellos la grabación no se parece a la pantalla. Lo que se lee, no.
 */
export function ocultarAtributo(nombre: string, valor: string): string {
  const n = nombre.toLowerCase()
  if (valor === '') return valor
  if (ATRIBUTOS_CON_TEXTO.has(n)) return '***'
  if (n.startsWith('data-') && !n.startsWith('data-analitica')) return '***'
  if (ATRIBUTOS_CON_DIRECCION.has(n)) return limpiarDireccion(valor)
  return valor
}

/** Los errores que arma el navegador: su mensaje describe el código, no a la persona. */
const ERRORES_DEL_NAVEGADOR = new Set([
  'TypeError',
  'ReferenceError',
  'RangeError',
  'SyntaxError',
  'URIError',
  'EvalError',
  'AggregateError',
  'InternalError',
  'DOMException',
  'AbortError',
  'NotAllowedError',
  'NotFoundError',
  'QuotaExceededError',
  'SecurityError',
  'InvalidStateError',
  'NetworkError',
  'TimeoutError',
  'DataCloneError',
])

export const MENSAJE_OCULTO = '[oculto]'

/**
 * EL MENSAJE DE UN ERROR DE PROGRAMACIÓN. Los nuestros (`Error` y los del
 * cliente de la API) pueden traer lo que contestó el servidor ("El cliente
 * Juan Pérez...") y se tapan enteros: el dónde lo dice la pila. Los del
 * navegador se quedan, sin lo que vaya entre comillas dobles (`JSON.parse`
 * copia ahí el texto que no pudo leer), sin correos y sin números.
 */
export function limpiarMensajeDeExcepcion(tipo: unknown, mensaje: unknown): string {
  if (typeof mensaje !== 'string' || mensaje === '') return ''
  if (typeof tipo !== 'string' || !ERRORES_DEL_NAVEGADOR.has(tipo)) return MENSAJE_OCULTO
  return mensaje
    .replace(/"[^"]*"/g, '"…"')
    .replace(/`[^`]*`/g, '`…`')
    .replace(/[^\s@'"]+@[^\s@'"]+/g, '…@…')
    .replace(/\d+/g, '#')
    .slice(0, 300)
}

const PROFUNDIDAD_MAXIMA = 8

function limpiarEnProfundidad(valor: unknown, clave: string, profundidad: number): unknown {
  if (profundidad > PROFUNDIDAD_MAXIMA) return valor
  if (typeof valor === 'string') {
    if (/pathname$/i.test(clave)) return limpiarRuta(valor)
    if (/^https?:\/\//i.test(valor)) return limpiarUrl(valor)
    return valor
  }
  if (Array.isArray(valor)) return valor.map((v) => limpiarEnProfundidad(v, clave, profundidad + 1))
  if (valor !== null && typeof valor === 'object') {
    const limpio: Record<string, unknown> = {}
    for (const [k, v] of Object.entries(valor as Record<string, unknown>)) {
      // El texto del elemento tocado: con `mask_all_text` no viene, y si viniera, no sale.
      if (k === '$el_text') continue
      const nueva = /^https?:\/\//i.test(k) ? limpiarUrl(k) : k
      limpio[nueva] = limpiarEnProfundidad(v, k, profundidad + 1)
    }
    return limpio
  }
  return valor
}

function limpiarExcepcion(propiedades: Record<string, unknown>): void {
  const lista = propiedades.$exception_list
  if (Array.isArray(lista)) {
    for (const item of lista) {
      if (item !== null && typeof item === 'object') {
        const excepcion = item as { type?: unknown; value?: unknown }
        excepcion.value = limpiarMensajeDeExcepcion(excepcion.type, excepcion.value)
      }
    }
  }
  if ('$exception_message' in propiedades) {
    propiedades.$exception_message = limpiarMensajeDeExcepcion(propiedades.$exception_type, propiedades.$exception_message)
  }
}

/**
 * LA ÚLTIMA REVISIÓN ANTES DE MANDAR (`before_send`): pasa por acá cada evento,
 * también los de PostHog. Las direcciones salen sin `?` y con `:id`; el texto
 * del elemento tocado se borra; el mensaje de los errores se tapa.
 *
 * La grabación (`$snapshot`) no se recorre entera: es grande, ya viene tapada
 * desde la grabadora, y sus direcciones pasaron por `limpiarDireccion`.
 */
export function limpiarEvento(evento: CaptureResult | null): CaptureResult | null {
  if (evento === null) return null
  if (evento.event === '$snapshot') {
    for (const [clave, valor] of Object.entries(evento.properties ?? {})) {
      if (typeof valor === 'string' && /^https?:\/\//i.test(valor)) evento.properties[clave] = limpiarUrl(valor)
    }
    return evento
  }
  evento.properties = limpiarEnProfundidad(evento.properties ?? {}, '', 0) as CaptureResult['properties']
  if (evento.$set) evento.$set = limpiarEnProfundidad(evento.$set, '', 0) as CaptureResult['$set']
  if (evento.$set_once) evento.$set_once = limpiarEnProfundidad(evento.$set_once, '', 0) as CaptureResult['$set_once']
  if (evento.event === '$exception') limpiarExcepcion(evento.properties)
  return evento
}

// ---------------------------------------------------------------------------
// Los eventos propios
// ---------------------------------------------------------------------------

/** Cada evento que el sistema manda. Agregar uno es agregarlo acá primero. */
export type Evento =
  | 'error_mostrado'
  | 'registro_abierto'
  | 'registro_enviado'
  | 'registro_pregunta'
  | 'registro_cuenta_creada'
  | 'registro_fallido'
  | 'correo_confirmado'
  | 'correo_no_confirmado'
  | 'primeros_pasos_vistos'
  | 'primeros_pasos_tocado'
  | 'primeros_pasos_descartado'
  | 'sii_paso'
  | 'venta_iniciada'
  | 'venta_cobrar'
  | 'venta_completada'
  | 'venta_no_salio'
  | 'venta_cancelada'
  | 'venta_abandonada'
  | 'producto_agregado'
  | 'producto_no_encontrado'
  | 'alta_en_el_mostrador_cerrada'
  | 'precio_consultado'
  | 'caja_abierta'
  | 'boleta_emitida'
  | 'boleta_rechazada'
  | 'cierre_caja_abierto'
  | 'cierre_caja_confirmado'
  | 'cierre_caja_fallido'
  | 'planilla_abierta'
  | 'planilla_plantilla_bajada'
  | 'planilla_revisada'
  | 'planilla_importada'
  | 'planilla_fallida'
  // La vitrina: alguien bajó una planilla gratis de /herramientas. Lleva solo
  // cuál (`planilla`: su código), para medir si el canal trae registros.
  | 'herramienta_descargada'

export type ValorDeEvento = string | number | boolean | null | undefined | readonly string[]
export type PropiedadesDeEvento = Record<string, ValorDeEvento>

/**
 * UNA PALABRA DE LISTA CERRADA: un código (`SIN_FOLIO`), un medio de pago, una
 * pantalla (`/configuracion#sii`). Sin espacios, sin puntos, sin arroba y sin
 * cinco números seguidos, que es como se ven un nombre, un RUT, un correo o un
 * código de barras. Lo que no calza sale como `[oculto]`: es la red por si
 * alguien, sin querer, manda texto que escribió la persona.
 */
const PALABRA_SEGURA = /^[A-Za-z0-9_\-/#:]{0,64}$/

function valorSeguro(valor: ValorDeEvento): ValorDeEvento {
  if (typeof valor === 'string') return PALABRA_SEGURA.test(valor) && !/\d{5,}/.test(valor) ? valor : MENSAJE_OCULTO
  if (typeof valor === 'number') return Number.isFinite(valor) ? valor : null
  if (Array.isArray(valor)) return valor.map((v) => valorSeguro(v) as string)
  return valor ?? null
}

export function propiedadesSeguras(propiedades: PropiedadesDeEvento): Record<string, ValorDeEvento> {
  const limpias: Record<string, ValorDeEvento> = {}
  for (const [clave, valor] of Object.entries(propiedades)) {
    if (valor === undefined) continue
    limpias[clave] = valorSeguro(valor)
  }
  return limpias
}

/** La pantalla donde está la persona, con los ids tapados y la pestaña si es una conocida. */
export function pantallaActual(): string {
  if (typeof window === 'undefined' || !window.location) return ''
  return limpiarRuta(window.location.pathname ?? '') + hashSeguro(window.location.hash ?? '')
}

// ---------------------------------------------------------------------------
// La conexión con PostHog
// ---------------------------------------------------------------------------

/** Lo que se usa de PostHog. Una interfaz chica para poder probarlo con uno falso. */
export interface ClienteDeAnalitica {
  init(clave: string, opciones: Partial<PostHogConfig>): unknown
  capture(evento: string, propiedades?: Record<string, unknown>): unknown
  identify(id: string): unknown
  register(propiedades: Record<string, unknown>): unknown
  reset(): unknown
  get_property(nombre: string): unknown
  get_distinct_id(): string
  startSessionRecording(): unknown
  stopSessionRecording(): unknown
}

type Cargador = () => Promise<{ default: ClienteDeAnalitica }>

let cliente: ClienteDeAnalitica | null = null
let estado: 'apagada' | 'cargando' | 'lista' = 'apagada'
/** Lo que se pidió mientras la librería se bajaba. Con tope: si nunca carga, no crece. */
let pendientes: Array<(c: ClienteDeAnalitica) => void> = []
const TOPE_DE_PENDIENTES = 100

function conCliente(accion: (c: ClienteDeAnalitica) => void): void {
  if (cliente !== null) {
    try {
      accion(cliente)
    } catch {
      // La medición nunca rompe la pantalla.
    }
    return
  }
  if (estado === 'cargando' && pendientes.length < TOPE_DE_PENDIENTES) pendientes.push(accion)
}

/** ¿Se está midiendo? Para los tests y para no trabajar de más. */
export function analiticaEncendida(): boolean {
  return estado !== 'apagada'
}

/** Lo que la espera necesita de la ventana; los tests pasan una de mentira. */
export interface VentanaQueCarga {
  document: { readyState: DocumentReadyState }
  addEventListener(evento: 'load', alTerminar: () => void, opciones: { once: true }): void
  requestIdleCallback?: (alDesocuparse: () => void, opciones: { timeout: number }) => unknown
  setTimeout(alCumplirse: () => void, ms: number): unknown
}

/** Lo más que se espera a que el navegador se desocupe antes de prender igual. */
export const ESPERA_MAXIMA_DESOCUPADO_MS = 3_000

/**
 * CUANDO LA PÁGINA YA TERMINÓ: después del `load` y del primer rato libre del
 * navegador. La librería de medición y su grabadora pesan más que la portada
 * entera, y en un celular bajarlas y arrancarlas al mismo tiempo que la página
 * le costaba casi medio segundo de pantalla trabada (Lighthouse, 03-11-2026).
 * Lo que pase mientras tanto no se pierde: queda en `pendientes`.
 */
export function cuandoLaPaginaTermine(ventana: VentanaQueCarga = window): Promise<void> {
  return new Promise((listo) => {
    const alDesocuparse = () => {
      if (typeof ventana.requestIdleCallback === 'function') {
        ventana.requestIdleCallback(() => listo(), { timeout: ESPERA_MAXIMA_DESOCUPADO_MS })
      } else {
        ventana.setTimeout(() => listo(), 0)
      }
    }
    if (ventana.document.readyState === 'complete') alDesocuparse()
    else ventana.addEventListener('load', alDesocuparse, { once: true })
  })
}

/**
 * PRENDE LA MEDICIÓN, si hay clave. La librería se baja recién acá, aparte
 * del resto y cuando la página ya terminó: sin clave nunca se pide. Devuelve
 * si quedó prendida.
 */
export async function iniciarAnalitica(
  env: VariablesDeAnalitica = import.meta.env as VariablesDeAnalitica,
  cargar: Cargador = async () => {
    await cuandoLaPaginaTermine()
    return import('posthog-js') as unknown as Promise<{ default: ClienteDeAnalitica }>
  },
): Promise<boolean> {
  const configuracion = configuracionDeAnalitica(env)
  if (configuracion === null || estado !== 'apagada') return false
  estado = 'cargando'
  try {
    const { default: posthog } = await cargar()
    posthog.init(configuracion.clave, opcionesDePosthog(configuracion.host, pantallaActual()))
    // Desde la pantalla de entrar ya se sabe de qué negocio es: "no me deja
    // entrar" se puede mirar por negocio antes de que alguien entre.
    const negocio = negocioDeLaDireccion()
    if (negocio !== null) posthog.register({ negocio })
    cliente = posthog
    estado = 'lista'
    const aHacer = pendientes
    pendientes = []
    for (const accion of aHacer) conCliente(accion)
    return true
  } catch {
    // Sin la librería (un bloqueador de publicidad, sin conexión) se sigue sin medir.
    estado = 'apagada'
    pendientes = []
    return false
  }
}

/** Solo para los tests: vuelve a como estaba antes de prender. */
export function apagarAnaliticaParaPruebas(): void {
  cliente = null
  estado = 'apagada'
  pendientes = []
  erroresRecientes.clear()
  ultimoAviso = null
  grabacionDetenidaPorRuta = false
}

/**
 * MANDA UN EVENTO. Se le suma la pantalla donde pasó, y cada valor pasa por
 * `propiedadesSeguras`.
 */
export function capturar(evento: Evento, propiedades: PropiedadesDeEvento = {}): void {
  if (estado === 'apagada') return
  const limpias = propiedadesSeguras({ pantalla: pantallaActual(), ...propiedades })
  conCliente((c) => c.capture(evento, limpias))
}

/**
 * UN EVENTO AL ABRIR una pantalla o un cuadro, una sola vez, con lo que había
 * en ese momento (el plan elegido en la vitrina, qué caja se cierra).
 */
export function useEventoAlAbrir(evento: Evento, propiedades: PropiedadesDeEvento = {}): void {
  const alAbrir = useRef(propiedades)
  useEffect(() => capturar(evento, alAbrir.current), [evento])
}

// ---------------------------------------------------------------------------
// Quién es
// ---------------------------------------------------------------------------

export interface PersonaDeLaSesion {
  /** El id del usuario (uuid). Lo único que identifica a la persona. */
  usuarioId: string
  esAdmin: boolean
}

export interface ContextoDeLaSesion {
  plan?: string | null
  estadoDelPlan?: string | null
  rubro?: string | null
  emiteConSii?: boolean
}

/**
 * El negocio de la dirección (`donclaudio.higestio.com`), con la misma regla
 * que `empresaDelSubdominio`, copiada para no colgar este archivo del cliente
 * de la API.
 */
function negocioDeLaDireccion(): string | null {
  if (typeof window === 'undefined' || !window.location) return null
  const host = window.location.hostname ?? ''
  const partes = host.split('.')
  const esUnNegocio =
    !/^[\d.]+$/.test(host) && partes.length >= 3 && !['www', 'app'].includes(partes[0]) && !host.endsWith('.up.railway.app')
  return esUnNegocio ? partes[0] : null
}

/** El negocio en el que se está: el de la dirección, o el último con que se entró en este equipo. */
function subdominioDelNegocio(): string | null {
  const deLaDireccion = negocioDeLaDireccion()
  if (deLaDireccion !== null) return deLaDireccion
  try {
    return localStorage.getItem('gestio.ultima.empresa')
  } catch {
    return null
  }
}

/**
 * LA PERSONA QUE ENTRÓ: solo su id. El nombre, el usuario y el correo no salen
 * nunca. Lo que se registra al lado (el negocio, el plan, si es administrador)
 * viaja con cada evento siguiente, para poder mirar por negocio o por plan.
 *
 * Si en este navegador estaba identificado otro (el mostrador lo usa más de
 * uno), primero se olvida al anterior: si no, PostHog mezclaría a los dos.
 */
export function identificarPersona(persona: PersonaDeLaSesion, contexto: ContextoDeLaSesion = {}): void {
  if (estado === 'apagada') return
  const id = persona.usuarioId
  const datos = propiedadesSeguras({
    negocio: subdominioDelNegocio(),
    es_admin: persona.esAdmin,
    plan: contexto.plan ?? null,
    estado_del_plan: contexto.estadoDelPlan ?? null,
    rubro: contexto.rubro ?? null,
    emite_sii: contexto.emiteConSii ?? null,
  })
  conCliente((c) => {
    if (c.get_property('$user_state') === 'identified' && c.get_distinct_id() !== id) c.reset()
    c.identify(id)
    c.register(datos)
  })
}

/** Al cerrar la sesión: el que entre después es otra persona, en el mismo negocio. */
export function olvidarPersona(): void {
  conCliente((c) => {
    c.reset()
    const negocio = negocioDeLaDireccion()
    if (negocio !== null) c.register({ negocio })
  })
}

/** Identifica a la persona cada vez que cambia algo de lo que se registra. */
export function useIdentificarPersona(persona: PersonaDeLaSesion | null, contexto: ContextoDeLaSesion = {}): void {
  const id = persona?.usuarioId ?? null
  const esAdmin = persona?.esAdmin ?? false
  const { plan = null, estadoDelPlan = null, rubro = null, emiteConSii } = contexto
  useEffect(() => {
    if (id !== null) identificarPersona({ usuarioId: id, esAdmin }, { plan, estadoDelPlan, rubro, emiteConSii })
  }, [id, esAdmin, plan, estadoDelPlan, rubro, emiteConSii])
}

// ---------------------------------------------------------------------------
// La grabación según la pantalla
// ---------------------------------------------------------------------------

let grabacionDetenidaPorRuta = false

/** Corta la grabación al entrar a una pantalla de `RUTAS_SIN_GRABAR` y la retoma al salir. */
export function alCambiarDeRuta(ruta: string): void {
  if (estado === 'apagada') return
  const sinGrabar = rutaSinGrabacion(ruta)
  conCliente((c) => {
    if (sinGrabar) {
      c.stopSessionRecording()
      grabacionDetenidaPorRuta = true
    } else if (grabacionDetenidaPorRuta) {
      // Retomar no la prende si en PostHog está apagada: solo deshace el corte.
      c.startSessionRecording()
      grabacionDetenidaPorRuta = false
    }
  })
}

/**
 * Para el ruteo: avisa cada cambio de pantalla. Con `useLayoutEffect` y no
 * `useEffect`: corre apenas React dibujó la pantalla nueva, antes de que la
 * grabadora alcance a leer esos cambios, así que lo primero de una pantalla
 * que no se graba tampoco se graba.
 */
export function useGrabacionSegunLaRuta(ruta: string): void {
  useLayoutEffect(() => alCambiarDeRuta(ruta), [ruta])
}

// ---------------------------------------------------------------------------
// Los errores que ve la persona
// ---------------------------------------------------------------------------

// Un `type` y no una interfaz: así se puede pasar entero como propiedades de un evento.
export type DetalleDelFallo = {
  codigo: string | null
  status: number | null
}

/**
 * EL CÓDIGO Y EL STATUS DE ALGO QUE FALLÓ, nunca el mensaje. Lee lo que el
 * cliente de la API le pega al error, y les pone nombre a los que no traen
 * código (sin conexión, el servidor que no contestó a tiempo).
 */
export function detalleDelFallo(error: unknown): DetalleDelFallo {
  if (typeof error === 'string') return { codigo: error, status: null }
  if (error === null || typeof error !== 'object') return { codigo: null, status: null }
  const { status, codigo, name } = error as { status?: unknown; codigo?: unknown; name?: unknown }
  const porNombre: Record<string, string> = {
    SinConexionError: 'SIN_CONEXION',
    TiempoAgotadoError: 'TIEMPO_AGOTADO',
    ErrorDelSistemaError: 'ERROR_DEL_SISTEMA',
    DemasiadosIntentosError: 'DEMASIADOS_INTENTOS',
  }
  const propio = {
    codigo: typeof codigo === 'string' ? codigo : typeof name === 'string' ? (porNombre[name] ?? null) : null,
    status: typeof status === 'number' ? status : null,
  }
  // Un `Error` pelado que alguien anotó al armarlo (los pedidos sin el cliente de la API).
  if (propio.codigo === null && propio.status === null && error instanceof Error) {
    const anotado = erroresRecientes.get(error.message)
    if (anotado) return { codigo: anotado.codigo, status: anotado.status }
  }
  return propio
}

/** Los errores que llegaron hace poco, por su mensaje, para saber su código cuando se muestren. */
const erroresRecientes = new Map<string, DetalleDelFallo & { en: number }>()
const VIGENCIA_DEL_ERROR_MS = 60_000
const TOPE_DE_ERRORES = 20

/**
 * ANOTA UN ERROR QUE PUEDE TERMINAR EN PANTALLA. Lo llama el cliente de la
 * API al armar cada error: la pantalla después muestra solo el mensaje, y acá
 * queda a qué código y status corresponde. El mensaje no sale de esta memoria.
 * Devuelve el mismo error, para escribirlo en una línea: `throw anotarError(e)`.
 */
export function anotarError<E>(error: E, detalle: Partial<DetalleDelFallo> = {}): E {
  if (estado === 'apagada') return error
  const mensaje = error instanceof Error ? error.message : null
  if (!mensaje) return error
  erroresRecientes.delete(mensaje)
  erroresRecientes.set(mensaje, { ...detalleDelFallo(error), ...detalle, en: Date.now() })
  if (erroresRecientes.size > TOPE_DE_ERRORES) {
    const masViejo = erroresRecientes.keys().next().value
    if (masViejo !== undefined) erroresRecientes.delete(masViejo)
  }
  return error
}

function detalleDelTexto(texto: string, ahora: number): DetalleDelFallo {
  const exacto = erroresRecientes.get(texto)
  if (exacto && ahora - exacto.en < VIGENCIA_DEL_ERROR_MS) return { codigo: exacto.codigo, status: exacto.status }
  // "No pudimos terminar de importar: <el mensaje>": el error va adentro de otra frase.
  for (const [mensaje, detalle] of [...erroresRecientes.entries()].reverse()) {
    if (ahora - detalle.en < VIGENCIA_DEL_ERROR_MS && texto.includes(mensaje)) {
      return { codigo: detalle.codigo, status: detalle.status }
    }
  }
  return { codigo: null, status: null }
}

let ultimoAviso: { texto: string; en: number } | null = null

/**
 * LA PERSONA VIO UN ERROR. Lo llaman el aviso de arriba (`toast` con tono de
 * error) y la caja roja (`ErrorBox`). Sale `error_mostrado` con la pantalla, el
 * código y el status; el texto no sale. Un error de la propia pantalla (un
 * campo que falta) sale sin código.
 */
export function avisarErrorMostrado(texto: string | null | undefined): void {
  if (estado === 'apagada' || !texto) return
  const ahora = Date.now()
  // El mismo error en el aviso y en la caja, al mismo tiempo, es uno solo.
  if (ultimoAviso !== null && ultimoAviso.texto === texto && ahora - ultimoAviso.en < 1500) return
  ultimoAviso = { texto, en: ahora }
  const { codigo, status } = detalleDelTexto(texto, ahora)
  capturar('error_mostrado', { codigo, status })
}

/** Para las pantallas que muestran el error en su propio cuadro, sin `ErrorBox`. */
export function useErrorMostrado(error: string | null | undefined): void {
  useEffect(() => avisarErrorMostrado(error), [error])
}

// ---------------------------------------------------------------------------
// La venta en el mostrador
// ---------------------------------------------------------------------------

export type PasoDeLaVenta = 'cuenta' | 'cobro'

export interface DatosDelCobro {
  medio_de_pago: string
  documento: string
  cantidad_items: number
}

export interface SeguimientoDeVenta {
  /** Cuántos renglones tiene la cuenta ahora. De vacía a algo, empieza; de algo a vacía sin cobrar, se canceló. */
  cuenta(renglones: number): void
  /** Se apretó Cobrar y pasó las revisiones de la pantalla. */
  cobrar(datos: DatosDelCobro): void
  /** La venta salió. Se llama ANTES de vaciar la cuenta. */
  completada(extra?: PropiedadesDeEvento): void
  /**
   * El cobro no siguió: un código propio (`FALTA_ELEGIR_LOCAL`) o el error que
   * llegó. `yaHabiaVenta` dice si el servidor ya la había creado, o sea que lo
   * que falló fue emitir el documento.
   */
  noSalio(motivo: unknown, yaHabiaVenta?: boolean): void
  /** La persona se fue del mostrador con la cuenta a medio armar. */
  dejar(): void
  /**
   * Cómo se va a cambiar la cuenta, dicho justo antes de cambiarla: si queda
   * vacía, la cancelación sale con ese `como`. Sirve para separar el que
   * aprieta "Vaciar" del que saca el último producto con la equis.
   */
  anotar(como: ComoSeVacio): void
}

export type ComoSeVacio = 'vaciar' | 'quitar'

/**
 * EL RECORRIDO DE UNA VENTA, como embudo: empieza, se cobra, sale. Y dónde se
 * corta cuando no sale. Puro, para probarlo sin pantalla; `enviar` es
 * `capturar` en el mostrador.
 */
export function seguimientoDeVenta(
  enviar: (evento: Evento, propiedades?: PropiedadesDeEvento) => void,
  ahora: () => number = () => Date.now(),
): SeguimientoDeVenta {
  // `null` hasta la primera lectura: una cuenta guardada que vuelve al abrir el
  // mostrador sigue siendo la venta de antes, no una nueva.
  let renglones: number | null = null
  let paso: PasoDeLaVenta = 'cuenta'
  let cobrada = false
  let ultimoCobro: DatosDelCobro | null = null
  let anotado: ComoSeVacio | null = null
  // Cuándo entró el primer producto. La cuenta que vuelve guardada no lo
  // sabe, y ahí la venta sale sin `segundos` antes que con un número falso.
  let empezo: number | null = null
  const segundos = () => (empezo === null ? undefined : Math.round((ahora() - empezo) / 1000))
  return {
    cuenta(nuevos) {
      const antes = renglones
      const como = anotado
      anotado = null
      renglones = nuevos
      if (antes === null) return
      if (antes === 0 && nuevos > 0) {
        paso = 'cuenta'
        cobrada = false
        ultimoCobro = null
        empezo = ahora()
        enviar('venta_iniciada')
      } else if (antes > 0 && nuevos === 0 && !cobrada) {
        enviar('venta_cancelada', { paso, cantidad_items: antes, como: como ?? 'otro', segundos: segundos() })
      }
    },
    cobrar(datos) {
      paso = 'cobro'
      ultimoCobro = datos
      enviar('venta_cobrar', { ...datos })
    },
    completada(extra = {}) {
      cobrada = true
      enviar('venta_completada', { ...ultimoCobro, ...extra, segundos: segundos() })
    },
    noSalio(motivo, yaHabiaVenta = false) {
      const fallo = detalleDelFallo(motivo)
      enviar('venta_no_salio', { paso: yaHabiaVenta ? 'emitir' : paso, ...fallo })
      const documento = ultimoCobro?.documento
      if (yaHabiaVenta && (documento === 'boleta' || documento === 'factura')) {
        enviar('boleta_rechazada', { documento, ...fallo })
      }
    },
    dejar() {
      if (renglones !== null && renglones > 0 && !cobrada) {
        enviar('venta_abandonada', { paso, cantidad_items: renglones, segundos: segundos() })
      }
    },
    anotar(como) {
      anotado = como
    },
  }
}

/** El seguimiento para el mostrador: lee la cuenta en cada cambio y avisa si se va con ella armada. */
export function useSeguimientoDeVenta(renglones: number): SeguimientoDeVenta {
  const ref = useRef<SeguimientoDeVenta | null>(null)
  if (ref.current === null) ref.current = seguimientoDeVenta(capturar)
  const seguimiento = ref.current
  useEffect(() => seguimiento.cuenta(renglones), [seguimiento, renglones])
  useEffect(() => () => seguimiento.dejar(), [seguimiento])
  return seguimiento
}

// ---------------------------------------------------------------------------
// Cómo entra cada producto a la cuenta
// ---------------------------------------------------------------------------

/**
 * POR DÓNDE ENTRÓ EL PRODUCTO. Es lo que dice si el mostrador se usa con la
 * pistola, buscando por nombre o tocando los azulejos, y cuánto se vende
 * fuera del catálogo: un negocio que vende mucho "sin código" tiene el
 * catálogo incompleto, y ese es el arreglo más barato que hay.
 */
export type ViaDeAgregado =
  | 'codigo'
  | 'busqueda'
  | 'mas_vendidos'
  | 'estante'
  | 'balanza'
  | 'unidad_alternativa'
  | 'presentacion'
  | 'presentacion_sumada'
  | 'sin_codigo'
  | 'alta_en_el_mostrador'
  | 'codigo_sumado'
  | 'consulta_de_precio'

/** Dónde se notó que el producto no estaba: al apretar Enter, en el botón de la lista o en la etiqueta de la balanza. */
export type OrigenDelNoEncontrado = 'enter' | 'boton' | 'balanza'

/**
 * LA PISTOLA ESCRIBE SOLA Y RÁPIDO: trece números en unas decenas de
 * milisegundos, cuando una persona tarda más de cien por tecla. Seis
 * caracteres como mínimo, para que un "pan" escrito rápido no cuente.
 */
export function pareceLector(caracteres: number, milisegundos: number): boolean {
  return caracteres >= 6 && milisegundos / caracteres < 30
}

/** Solo números y seis o más: un código de barras o un código interno, nunca un nombre. */
export function pareceCodigo(texto: string): boolean {
  return /^\d{6,}$/.test(texto.trim())
}

/**
 * CUÁNTO TARDÓ EN ESCRIBIRSE LO QUE HAY EN EL BUSCADOR, desde la primera
 * letra. Lo escrito no se guarda: solo cuándo empezó.
 */
export function medidorDeTecleo(ahora: () => number = () => performance.now()) {
  let desde: number | null = null
  return {
    cambio(antes: string, despues: string) {
      if (despues === '') desde = null
      else if (antes === '' || desde === null) desde = ahora()
    },
    esLector(caracteres: number): boolean {
      return desde !== null && pareceLector(caracteres, ahora() - desde)
    },
  }
}

export function capturarAgregado(via: ViaDeAgregado, lector = false): void {
  capturar('producto_agregado', { via, lector })
}

/** Sin lo que se escribió: solo si parecía un código y si llegó por la pistola. */
export function capturarNoEncontrado(origen: OrigenDelNoEncontrado, texto: string, lector = false): void {
  capturar('producto_no_encontrado', { origen, parece_codigo: pareceCodigo(texto), lector })
}

/**
 * EL FOLIO QUE TRAJO EL PAPEL. Con folio, el documento salió; sin folio, el
 * papel no sirve como boleta, y eso es lo que hay que ver si se repite.
 */
export function capturarEmision(documento: 'boleta' | 'factura', folio: number | null | undefined): void {
  if (folio != null) capturar('boleta_emitida', { documento })
  else capturar('boleta_rechazada', { documento, codigo: 'SIN_FOLIO_AL_IMPRIMIR', status: null })
}
