import { http } from './client'
import {
  demasiadosIntentos,
  DemasiadosIntentosError,
  mensajeDeRespuesta,
  SinConexionError,
  textoDelServidor,
} from './errores'
import { anotarError } from '../lib/analitica'

const BASE = import.meta.env.VITE_API_URL ?? '/api'

export interface Terminologia {
  terminoVenta: string
  terminoRemito: string
  terminoUnidad: string
  terminoCliente: string
  terminoProducto: string
}

export interface Modulos {
  usaRemitos: boolean
  emiteConSii: boolean
  stockActivo: boolean
  usaProduccion: boolean
}

export interface Configuracion {
  tenantId: string
  rubro: string
  terminologia: Terminologia
  colorPrimario: string
  colorSecundario: string
  modulos: Modulos
  logo: string | null
  /** Datos del local para el ticket. Ver `configApi.negocio`. */
  nombreFantasia: string | null
  direccionNegocio: string | null
  telefonoNegocio: string | null
  mensajePieTicket: string | null
  /**
   * La identidad tributaria del negocio: con qué RUT factura, cómo se llama
   * legalmente y a dónde se le escribe. La necesita cualquier comercio desde
   * el primer día, emita o no al SII.
   */
  rutNegocio?: string | null
  tipoContribuyente?: 'persona' | 'empresa' | null
  razonSocial?: string | null
  giroNegocio?: string | null
  emailNegocio?: string | null
  /**
   * Cuándo el SII confirmó el RUT, o `null` si todavía es solo un dato
   * declarado. Nosotros podemos revisar que esté bien escrito; que exista y sea
   * de este negocio solo lo prueba el SII, aceptando un documento emitido con
   * ese RUT y su certificado digital.
   */
  rutVerificadoEl?: string | null
  /**
   * Qué prueba es. `padron_dte`: figura en el padrón público del SII.
   * `caf`: el archivo de folios firmado por el SII dice ese RUT.
   * `dte_aceptado`: el SII aceptó un documento firmado con su certificado.
   */
  rutVerificadoPor?: 'padron_dte' | 'caf' | 'dte_aceptado' | null
  /** Cuándo le preguntamos al SII por última vez, figure o no. */
  rutConsultadoEl?: string | null
  /** La razón social como la tiene el SII, cuando alguna consulta la trajo. */
  razonSocialSii?: string | null
  /**
   * Lo que contestó a las preguntas del alta, o `null` si no pasó por ellas.
   * Ausente en un servidor de antes. El Resumen lo usa para no dejar descartar
   * la emisión al que dijo que emite con HiGestio.
   */
  respuestasDelAlta?: Record<string, boolean> | null
  moneda: string
  /** Las claves de módulo que el negocio tiene encendidas. Arman el menú. */
  modulosActivos?: string[]
  /**
   * La caja con banco y tarjetas (`true`) o la simple. Era el módulo "Caja
   * completa" hasta el 24-10-2026. Opcional: el servidor de antes no lo manda
   * (ahí se lee del módulo, ver `configuracionDeHoy`).
   */
  cajaConBanco?: boolean
  /** `al_entregar` o `con_guia`: cuándo sale la mercadería y cuándo el documento. */
  circuitoDespacho?: 'al_entregar' | 'con_guia'
  /** Si cada compra recalcula sola el costo del producto. */
  elCostoLoActualizaLaCompra?: boolean
  /** Qué trae la etiqueta de la balanza. `null` = el negocio no pesa. */
  formatoBalanza?: 'peso' | 'precio' | null
  /** Con cuántos dígitos fijos empieza la etiqueta: 2 (de fábrica) o 1. */
  prefijoBalanza?: 1 | 2
  /**
   * El descuento a mano más grande que el cajero da solo, en % del renglón.
   * Más que esto, Vender pide la clave de un administrador. `null` = sin tope;
   * `undefined` = un backend anterior, que no lo tiene (no se pide nada).
   */
  topeDescuentoManual?: number | null
  /**
   * A qué hora termina el día del negocio ('HH:MM'): con '05:00', lo vendido
   * de madrugada es de ayer en el Resumen, Reportes y Mis ventas. `undefined`
   * = un servidor anterior: a medianoche, como siempre.
   */
  horaFinDelDia?: string
}

/** Lo que se puede corregir del negocio. Ausente = no se toca; null lo borra. */
export interface DatosNegocioInput {
  nombreFantasia?: string | null
  direccion?: string | null
  telefono?: string | null
  mensajePie?: string | null
  /** RUT del negocio. Se manda normalizado (sin puntos, con guion). */
  rut?: string | null
  tipoContribuyente?: 'persona' | 'empresa' | null
  razonSocial?: string | null
  giro?: string | null
  email?: string | null
  /** Data URI de la imagen. null saca el logo. */
  logo?: string | null
}

/** Lo que devuelve la consulta al padrón del SII. Ver `configApi.verificarRut`. */
export interface VerificacionRut {
  /**
   * `figura`: el SII lo conoce. `no_figura`: no está entre los autorizados a
   * emitir documentos electrónicos, lo que NO quiere decir que el RUT no exista
   * (un negocio que recién parte todavía no pidió esa autorización).
   * `sin_respuesta`: no pudimos preguntar.
   */
  resultado: 'figura' | 'no_figura' | 'sin_respuesta'
  rut: string | null
  razonSocialSii: string | null
  /** El SII tiene otra razón social que la que se escribió acá. */
  razonSocialDifiere: boolean
}

export const configApi = {
  /** Cuándo sale la mercadería del depósito y cuándo se emite el documento. */
  circuitoDespacho: (circuito: 'al_entregar' | 'con_guia') =>
    http.patch('/configuracion/despacho', { circuito }),
  /**
   * Si cada compra recalcula sola el costo del producto.
   *
   * Encendido, la factura del proveedor lo recalcula por promedio ponderado y
   * el margen de los reportes deja de comparar una venta de hoy contra un costo
   * de hace meses. Se apaga para el negocio que lo administra a mano.
   */
  costoAutomatico: (activo: boolean) =>
    http.patch('/configuracion/costo-automatico', { activo }),
  /** Qué trae adentro la etiqueta que imprime la balanza, y cómo empieza. `null` la apaga. */
  formatoBalanza: (formato: 'peso' | 'precio' | null, prefijo?: 1 | 2) =>
    http.patch('/configuracion/balanza', { formato, prefijo }),
  /** Hasta qué % de descuento a mano no se pide la clave de un administrador. `null` = sin tope. */
  topeDescuento: (porcentaje: number | null) =>
    http.patch('/configuracion/tope-descuento', { porcentaje }),
  /** A qué hora termina el día del negocio ('HH:MM', de 00:00 a 08:00 en la pantalla). */
  finDelDia: (hora: string) => http.patch<void>('/configuracion/fin-del-dia', { hora }),
  get: () => http.get<Configuracion>('/configuracion'),
  colores: (primario: string, secundario: string) =>
    http.patch<unknown>('/configuracion/colores', { primario, secundario }),
  /** Cambios parciales: se manda solo lo que cambió (el dominio rechaza vacíos). */
  terminologia: (cambios: Partial<Terminologia>) =>
    http.patch<unknown>('/configuracion/terminologia', cambios),
  /** Datos del local que salen en el ticket, y el logo. */
  negocio: (cambios: DatosNegocioInput) => http.patch<unknown>('/configuracion/negocio', cambios),
  /**
   * Le pregunta al SII si el RUT del negocio existe. Deja constancia cuando
   * figura: el sello queda guardado con la fecha y la razón social.
   */
  verificarRut: () => http.post<VerificacionRut>('/configuracion/negocio/verificar-rut', {}),
  /**
   * LA CAJA SIMPLE O CON BANCO Y TARJETAS (24-10-2026). Era el módulo "Caja
   * completa"; ahora es un ajuste de la Caja. Solo administradores.
   */
  cajaConBanco: (conBanco: boolean) => http.patch<void>('/configuracion/caja', { conBanco }),
  /**
   * LE CAMBIA LA DIRECCIÓN AL NEGOCIO.
   *
   * Nada de lo que tiene adentro se mueve: todo cuelga del identificador, que
   * no cambia. Lo que sí muere es la dirección vieja. Devuelve la nueva, para
   * poder llevar a la persona hasta allá.
   */
  cambiarDireccion: (tenantId: string, subdominio: string) =>
    http.patch<{ hostname: string }>(`/tenants/${tenantId}/subdominio`, { subdominio }),
  /**
   * LE CAMBIA EL RUBRO AL NEGOCIO. No es cosmético: el servidor vuelve a poner
   * las palabras, el color y los módulos que trae ese rubro. Solo administradores.
   */
  cambiarRubro: (tenantId: string, rubro: string) =>
    http.patch<void>(`/tenants/${tenantId}/rubro`, { rubro }),
}

/** Resuelve el subdominio (lo que el usuario escribe como "negocio") al tenant. Pre-auth. */
/**
 * Se lanza cuando no se pudo ni preguntar: el servidor está caído, el wifi del
 * local se cortó, o el túnel se cayó.
 *
 * Existe porque decirle "no encontramos ese negocio" a alguien que escribió
 * bien el nombre lo manda a buscar el error donde no está. Son dos cosas
 * distintas y tienen que decirse distinto. Vive en `errores.ts` (la usa
 * también el cliente autenticado); acá se re-exporta para quien ya la importaba.
 */
export { SinConexionError }

/**
 * Todos los rubros que el sistema sabe NOMBRAR, para mostrarle al comerciante a
 * qué se dedica su negocio.
 *
 * Es la lista de lectura: un código que no está acá se muestra pelado. Para
 * ofrecerle un rubro a alguien que recién se registra está
 * `RUBROS_QUE_SE_OFRECEN`.
 *
 * El restaurant no está: es un producto aparte desde el 19-10-2026 (su página
 * de venta es /sistema-para-restaurantes), y HiGestio ya no lo sabe atender.
 */
// LOS CUATRO RUBROS (24-10-2026, decisión del dueño). Eran siete: el genérico,
// el almacén y la verdulería se juntaron, y la bodega con la distribuidora. Los
// códigos de antes los traduce `rubroDeHoy` (lib/claves-de-modulo).
export const RUBROS = [
  { codigo: 'almacen', nombre: 'Almacén, minimarket o verdulería' },
  { codigo: 'botilleria', nombre: 'Botillería' },
  { codigo: 'panaderia', nombre: 'Panadería' },
  { codigo: 'distribuidora', nombre: 'Mayorista o distribuidora' },
] as const

/**
 * Los rubros que HOY se le ofrecen al que se registra. Hoy son todos los que el
 * sistema sabe nombrar; queda separada de `RUBROS` para el día que un rubro se
 * deje de ofrecer sin dejar de nombrarse.
 */
export const RUBROS_QUE_SE_OFRECEN = RUBROS

export interface AltaDeNegocio {
  nombre: string
  subdominio: string
  rubro: string
  rut?: string | null
  /**
   * A dónde escribirle al dueño. Es lo único con lo que se puede recuperar una
   * cuenta perdida y avisarle que se le termina la prueba.
   */
  email?: string
  /**
   * Con qué plan arranca. Hay uno solo desde el 08-11-2026: el alta manda
   * siempre `inicio`.
   */
  plan?: string
  /** Quién va a entrar. La clave la elige quien se registra, no el servidor. */
  admin: { username?: string; password: string }
  /**
   * Si se registró con Google, la credencial que dio.
   *
   * Cuando va, el correo del negocio lo saca el servidor de ahí y no de
   * `email`: lo que se tipea no prueba nada, y ese correo es la llave para
   * recuperar el acceso.
   */
  googleIdToken?: string
  /**
   * La respuesta de la casilla de Cloudflare (Turnstile), si el registro la
   * mostró (#141). Un backend con la clave secreta puesta rechaza el alta sin
   * ella; sin la clave, ni la mira.
   */
  captcha?: string
  /**
   * Que marcó la casilla de los Términos y condiciones y la Política de
   * privacidad, y qué versión leyó (PRD del onboarding, O9-RF3). En producción
   * el backend rechaza el alta sin `aceptaTerminos: true`.
   */
  aceptaTerminos?: boolean
  versionTerminos?: string
  /**
   * Lo que contestó a las preguntas del alta: Sí o No a cada una, con las
   * claves que da `GET /tenants/preguntas-del-alta`. Decide con qué módulos
   * nace. Un servidor de antes lo ignora y usa las del rubro.
   */
  respuestas?: Record<string, boolean>
}

/** Una pregunta de Sí o No del alta, como la manda el servidor. */
export interface PreguntaDelAlta {
  clave: string
  texto: string
  ayuda: string | null
  /** Los módulos que enciende el Sí. */
  modulos: string[]
  /** Solo se pregunta si a esta otra le dijo que Sí. */
  soloSi: string | null
  /** Cómo se llaman los botones cuando no son Sí y No. */
  opciones: { si: string; no: string } | null
}

export interface TipoDeNegocioDelAlta {
  codigo: string
  nombre: string
  /** Con qué rubro se guarda: "Otro" es un almacén. */
  rubro: string
  /** Lo que viene marcado: Sí o No a cada pregunta. */
  marcadas: Record<string, boolean>
  /** Lo que ese tipo casi nunca hace: no se le pregunta y queda en No. */
  noSePregunta: string[]
}

export interface PreguntasDelAlta {
  preguntas: PreguntaDelAlta[]
  tipos: TipoDeNegocioDelAlta[]
  /** Los módulos que vienen siempre, sin pregunta. */
  siempre: string[]
  /** Nombre y dependencias de cada módulo que se nombra. */
  modulos: Record<string, { nombre: string; requiere: string[] }>
  /** Lo que se dice de un módulo que no se enciende al tiro aunque diga Sí. */
  seEnciendenDespues: Record<string, string>
}

/**
 * LAS PREGUNTAS DEL ALTA. Públicas: se hacen antes de que exista el negocio.
 * `null` si no se pudieron traer (sin conexión, o un servidor de antes que no
 * las tiene): el registro sigue andando sin ellas, como antes.
 */
export async function preguntasDelAlta(): Promise<PreguntasDelAlta | null> {
  try {
    const res = await fetch(`${BASE}/tenants/preguntas-del-alta`)
    if (!res.ok) return null
    const cuerpo = (await res.json()) as Partial<PreguntasDelAlta> | null
    if (!cuerpo || !Array.isArray(cuerpo.preguntas) || !Array.isArray(cuerpo.tipos)) return null
    return {
      preguntas: cuerpo.preguntas,
      tipos: cuerpo.tipos,
      siempre: cuerpo.siempre ?? [],
      modulos: cuerpo.modulos ?? {},
      seEnciendenDespues: cuerpo.seEnciendenDespues ?? {},
    }
  } catch {
    return null
  }
}

/**
 * Por qué no se puede usar esa dirección, o que sí se puede.
 *
 * `tomado` se arregla eligiendo otra, `invalido` borrando el carácter que
 * sobra, y `reservado` no se arregla de ninguna manera: la ocupa la
 * plataforma. Antes el registro deducía la respuesta preguntando si existía el
 * negocio, y las reservadas le figuraban como libres hasta apretar el botón.
 */
export type DisponibilidadSubdominio = 'libre' | 'tomado' | 'reservado' | 'invalido'

export async function disponibilidadSubdominio(
  subdominio: string,
): Promise<DisponibilidadSubdominio> {
  let res: Response
  try {
    res = await fetch(`${BASE}/tenants/disponibilidad/${encodeURIComponent(subdominio)}`)
  } catch {
    throw new SinConexionError()
  }
  if (res.status === 429) throw new EsperaParaComprobarError(Number(res.headers.get('Retry-After')))
  if (!res.ok) throw new Error('No pudimos comprobar esa dirección')
  return ((await res.json()) as { estado: DisponibilidadSubdominio }).estado
}

/**
 * EL SERVIDOR PIDE ESPERAR antes de volver a comprobar una dirección (429).
 *
 * Tiene un límite de consultas por minuto, y quien escribe despacio lo pasaba:
 * cada pausa era una consulta. Trae los segundos que pidió esperar, o `NaN` si
 * no los dijo.
 */
export class EsperaParaComprobarError extends Error {
  readonly segundos: number
  constructor(segundos: number) {
    super('Hay que esperar un momento para volver a comprobar la dirección')
    this.segundos = segundos
  }
}

/**
 * DA DE ALTA UN NEGOCIO. Público: es la puerta de entrada de un cliente nuevo.
 *
 * Devuelve el hostname que le queda al negocio. La clave del administrador va
 * en el cuerpo y no se guarda en claro en ningún lado.
 */
export async function registrarNegocio(datos: AltaDeNegocio): Promise<{ id: string; hostname: string }> {
  let res: Response
  try {
    res = await fetch(`${BASE}/tenants`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(datos),
    })
  } catch {
    throw new SinConexionError()
  }
  const cuerpo: unknown = await res.json().catch(() => null)
  if (!res.ok) {
    // Lo que diga el servidor (la dirección tomada, una clave demasiado común
    // o que lleva el nombre del negocio, demasiados intentos) es lo que la
    // persona tiene que leer para poder corregirlo.
    const delServidor = textoDelServidor(cuerpo)
    if (res.status === 429) throw new DemasiadosIntentosError(delServidor)
    if (res.status >= 500) throw new Error(mensajeDeRespuesta(res.status, delServidor))
    throw new Error(delServidor ?? 'No pudimos crear el negocio')
  }
  return cuerpo as { id: string; hostname: string }
}

/**
 * LA EMPRESA QUE SALE DE LA DIRECCIÓN.
 *
 * Cada negocio entra por su propio subdominio (`minimarket.higestio.com`), así
 * que ahí ya sabemos a qué empresa quiere entrar y no hace falta pedírsela.
 * Devuelve `null` en local, en la dirección de Railway, y en el dominio pelado:
 * ahí sí hay que preguntar.
 */
export function empresaDelSubdominio(): string | null {
  const host = window.location.hostname
  if (host === 'localhost' || /^[\d.]+$/.test(host)) return null
  const partes = host.split('.')
  if (partes.length < 3) return null
  const primera = partes[0]
  // `www` y `app` no son negocios; la dirección de Railway tampoco.
  if (['www', 'app'].includes(primera) || host.endsWith('.up.railway.app')) return null
  return primera
}

/**
 * LO QUE ESCRIBE LA PERSONA, CONVERTIDO A LA DIRECCIÓN DEL NEGOCIO.
 *
 * "Almacén Doña Rosa", "almacen dona rosa", "AlmacenDonaRosa" y
 * "almacendonarosa.higestio.com" son la misma empresa. Antes cualquiera de las
 * tres primeras daba "No encontramos ese negocio", y la persona borraba y
 * probaba a ciegas. Se quitan espacios, tildes, mayúsculas, la ñ pasa a n, y se
 * saca el dominio si lo pegó entero. La misma limpieza que hace el registro al
 * armar la dirección, así lo que se registró y lo que se escribe coinciden.
 */
export function normalizarEmpresa(escrito: string): string {
  return escrito
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .replace(/\.higestio\.com.*$/, '')
    .replace(/\/.*$/, '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9-]/g, '')
}

export async function resolverEmpresa(subdominio: string): Promise<{ id: string; nombre: string }> {
  let res: Response
  try {
    res = await fetch(`${BASE}/tenants/por-subdominio/${encodeURIComponent(normalizarEmpresa(subdominio))}`)
  } catch {
    // `fetch` solo tira excepción cuando NO llegó a preguntar. Si el servidor
    // contestó, aunque sea un 404, entra por el camino de abajo.
    throw new SinConexionError()
  }
  // SOLO el 404 significa "no existe". Un 5xx (el servidor reiniciando, un
  // despliegue) o un 429 no dicen nada sobre la empresa, y decirle "no existe"
  // a alguien que la escribió bien lo manda a arreglar lo que no está roto.
  if (res.status === 404) {
    throw anotarError(new Error(`No encontramos el negocio "${subdominio}"`), { codigo: 'EMPRESA_NO_EXISTE', status: 404 })
  }
  // Demasiadas consultas seguidas: tampoco dice nada de la empresa, pero sí
  // que hay que esperar, y "revisa tu conexión" lo mandaría a mirar el wifi.
  if (res.status === 429) throw await demasiadosIntentos(res)
  if (!res.ok) throw new SinConexionError()
  return (await res.json()) as { id: string; nombre: string }
}

/** Aplica el color de acento del tenant a la UI (whitelabel). */
export function aplicarAcento(hex: string | null | undefined) {
  if (hex) document.documentElement.style.setProperty('--color-acento', hex)
}

export function limpiarAcento() {
  document.documentElement.style.removeProperty('--color-acento')
}
