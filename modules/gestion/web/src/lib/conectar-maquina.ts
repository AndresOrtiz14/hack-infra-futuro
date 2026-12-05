import { detalleDelError } from '../api/error-con-detalle'
import { ErrorDelSistemaError, mensajeDeRespuesta, SinConexionError } from '../api/errores'
import {
  CREDENCIAL_RECHAZADA,
  VUELTA_DE_MERCADO_PAGO,
  type CobroSeguido,
  type ConexionDeMaquinas,
  type FormaDeConectar,
  type Maquina,
  type ProveedorDeMaquina,
  type ProveedorParaConectar,
  type ResultadoDeLaPrueba,
} from '../api/maquinas'
import type { IdentidadDelAgente, MarcaPorElAgente } from './agente-local'

/**
 * CONECTAR LA MÁQUINA DE TARJETAS, sin pantalla (PRD del cobro integrado, M2).
 *
 * Quien conecta la máquina es el dueño, una vez, un día tranquilo y con el
 * celular al lado. No sabe qué es una API key ni tiene por qué saberlo. Por eso
 * el asistente es de tres pasos (qué máquina, conectarla, probarla) y cada
 * pantalla hace una sola cosa.
 *
 * Todo lo que se decide acá (en qué paso está, adónde vuelve, qué se le dice con
 * cada respuesta del servidor) vive en funciones puras para poder probarlo: en
 * este repositorio no se montan componentes.
 */

// ---------------------------------------------------------------------------
// Paso 1: ¿qué máquina tienes?
// ---------------------------------------------------------------------------

export type MarcaDeMaquina = 'mercadopago' | 'tuu' | 'getnet' | 'transbank'
export type MarcaConectable = 'mercadopago' | 'tuu' | MarcaPorElAgente

export interface OpcionDeMaquina {
  marca: MarcaDeMaquina
  nombre: string
  /** Una línea: cómo se conecta, o por qué todavía no. */
  descripcion: string
  conectable: boolean
}

/**
 * LAS CUATRO QUE MÁS SE VEN EN UN MOSTRADOR CHILENO. Getnet y Transbank se
 * conectan desde el 29-10-2026 por el agente, el programa chico que se instala
 * en el computador de la caja: Getnet en modo integrado solo se deja hablar
 * desde el wifi del local, y Transbank POS Integrado va por cable. Si alguna
 * marca vuelve a quedar sin poder conectarse, se deja a la vista con
 * `conectable: false` y el motivo: esconderla haría que su dueño la buscara y
 * creyera que no la entendimos.
 *
 * Sin fotos de las marcas: no tenemos imágenes propias de cada máquina, y una
 * foto sacada de otro lado no es nuestra para ponerla.
 */
export const OPCIONES_DE_MAQUINA: readonly OpcionDeMaquina[] = [
  {
    marca: 'mercadopago',
    nombre: 'Mercado Pago Point',
    descripcion: 'Se conecta con la cuenta de Mercado Pago de tu máquina.',
    conectable: true,
  },
  {
    marca: 'tuu',
    nombre: 'TUU',
    descripcion: 'De Haulmer. Se conecta con una clave que sacas de tu Espacio de trabajo.',
    conectable: true,
  },
  {
    marca: 'getnet',
    nombre: 'Getnet',
    descripcion: 'Por el wifi del local, con un programa en el computador de la caja.',
    conectable: true,
  },
  {
    marca: 'transbank',
    nombre: 'Transbank',
    descripcion: 'POS Integrado por cable al computador de la caja, con un programa que se instala ahí.',
    conectable: true,
  },
]

/**
 * LAS QUE SE OFRECEN PARA CONECTAR UNA NUEVA (29-11-2026, #22 de la lista).
 * Getnet y Transbank no, hasta probarlos con una máquina real: las cabeceras de
 * higestio.com no dejan que la página le hable al agente del computador, y un
 * dueño que las conectara no podría cobrar. Aquí sí se esconden (y no quedan
 * "Pronto"), porque no hay fecha que prometer. Las que ya estaban conectadas
 * siguen en la lista de máquinas, como siempre; el servidor tampoco deja
 * conectar una nueva de esas dos.
 */
const MARCAS_SIN_PROBAR: readonly MarcaDeMaquina[] = ['getnet', 'transbank']

export function opcionesQueSeOfrecen(): readonly OpcionDeMaquina[] {
  return OPCIONES_DE_MAQUINA.filter((o) => !MARCAS_SIN_PROBAR.includes(o.marca))
}

/**
 * DE QUÉ FORMAS SE PUEDE CONECTAR ESA MARCA, según lo que lista el servidor.
 *
 * Mercado Pago tiene dos puertas: el botón que lleva a su página (OAuth) y pegar
 * la credencial de la cuenta. La segunda existe porque el botón depende de que
 * la aplicación de HiGestio esté habilitada como Marketplace allá, y mientras
 * eso no está el dueño igual tiene que poder conectar su máquina.
 *
 * SI EL SERVIDOR NO LISTA LAS FORMAS, el asistente se comporta como siempre: el
 * botón para Mercado Pago y la clave para TUU. Así una pantalla nueva contra un
 * backend viejo no ofrece una puerta que no existe.
 *
 * Getnet y Transbank tienen una sola puerta cada una y no se elige nada: Getnet
 * por el wifi del local y Transbank por el cable, las dos por el agente.
 */
export function formasDeConectar(
  marca: MarcaConectable,
  proveedores: readonly ProveedorParaConectar[] | null | undefined,
): readonly FormaDeConectar[] {
  if (marca === 'getnet') return ['red_del_local']
  if (marca === 'transbank') return ['cable_del_local']
  const porDefecto: readonly FormaDeConectar[] = marca === 'tuu' ? ['credencial'] : ['boton']
  const suyo = proveedores?.find((p) => p.proveedor === marca)
  if (suyo === undefined) return porDefecto
  // Las puertas del agente no son de Mercado Pago ni de TUU: si vinieran, se ignoran.
  const listadas = (suyo.formas ?? []).filter(
    (f): f is FormaDeConectar => f === 'boton' || f === 'credencial',
  )
  // Sin `formas` manda el campo viejo, que trae una sola.
  if (listadas.length === 0) return suyo.forma === 'api_key' ? ['credencial'] : porDefecto
  // El orden es el de siempre: primero el botón, que es de un toque.
  return (['boton', 'credencial'] as const).filter((f) => listadas.includes(f))
}

/** Cómo se llama cada puerta en el botón que la abre. */
export const NOMBRE_DE_LA_FORMA: Record<FormaDeConectar, string> = {
  boton: 'Conectar con el botón',
  credencial: 'Pegar la llave de la máquina',
  red_del_local: 'Por el wifi del local',
  cable_del_local: 'Por cable al computador',
}

// ---------------------------------------------------------------------------
// Los pasos del asistente
// ---------------------------------------------------------------------------

/** La máquina recién guardada, o la que se vuelve a probar desde la lista. */
export interface MaquinaEnPrueba {
  id: string
  nombre: string
  proveedor: ProveedorDeMaquina
  sucursalId: string | null
  /**
   * La serie, o en Getnet su IP y en Transbank su puerto: es a donde el agente
   * le habla al probarla. Solo hace falta en esas dos.
   */
  serial?: string
}

export type PasoDelAsistente =
  /** 1. ¿Qué máquina tienes? */
  | { paso: 'elegir' }
  /** 2. Mercado Pago: el botón que lleva a su página (OAuth). */
  | { paso: 'mp-cuenta'; motivo: 'nueva' | 'vencida' | 'volvio-con-error' }
  /**
   * 2. Mercado Pago pegando la credencial de la cuenta. `cambiar` es que ya
   * había una guardada: la nueva reemplaza a la de antes.
   */
  | { paso: 'mp-credencial'; motivo: 'nueva' | 'cambiar' }
  /** 2. Mercado Pago, ya conectada: elegir la máquina de la lista, nombre y local. */
  | { paso: 'mp-maquina'; conexionId: string }
  /**
   * 2. TUU en espacio.haulmer.com: activar el Modo Integración y, si el negocio
   * todavía no la tiene, pegar la API key. `conexionId` en null es justamente
   * eso: falta la clave. `claveMala` dice que había una y dejó de servir.
   */
  | { paso: 'tuu-espacio'; conexionId: string | null; claveMala: boolean }
  /** 2. TUU en la máquina: el modo en la máquina, la serie, el nombre y el local. */
  | { paso: 'tuu-maquina'; conexionId: string }
  /**
   * 2. Getnet o Transbank: emparejar este computador con el agente (instalarlo
   * si falta). `conexionId` en null es que el negocio todavía no tiene la
   * conexión de esa marca: se hace de un toque, sin credencial.
   */
  | { paso: 'agente'; marca: MarcaPorElAgente; conexionId: string | null }
  /** 2. Getnet o Transbank con el agente listo: la IP o el puerto, el nombre y el local. */
  | { paso: 'agente-maquina'; marca: MarcaPorElAgente; conexionId: string }
  /** 3. Probar. `desdeLaLista` es volver a probar una que ya estaba conectada. */
  | { paso: 'probar'; maquina: MaquinaEnPrueba; desdeLaLista: boolean }
  /** Terminado: usarla en este equipo y el aviso del SII. */
  | { paso: 'lista'; maquina: MaquinaEnPrueba }

/**
 * La conexión con la que se puede seguir: conectada, y si hubiera dos del mismo
 * proveedor, la más nueva.
 */
export function conexionVigente(
  conexiones: readonly ConexionDeMaquinas[],
  proveedor: ProveedorDeMaquina,
): ConexionDeMaquinas | null {
  return masNueva(conexiones.filter((c) => c.proveedor === proveedor && c.estado === 'conectada'))
}

/** La que existe pero no sirve: vencida o con error. */
export function conexionConProblemas(
  conexiones: readonly ConexionDeMaquinas[],
  proveedor: ProveedorDeMaquina,
): ConexionDeMaquinas | null {
  return masNueva(conexiones.filter((c) => c.proveedor === proveedor && c.estado !== 'conectada'))
}

function masNueva(conexiones: ConexionDeMaquinas[]): ConexionDeMaquinas | null {
  if (conexiones.length === 0) return null
  return [...conexiones].sort((a, b) => (a.creadaEl < b.creadaEl ? 1 : a.creadaEl > b.creadaEl ? -1 : 0))[0]
}

/**
 * ADÓNDE LLEVA ELEGIR UNA MÁQUINA.
 *
 * Lo que ya está hecho no se vuelve a pedir: con Mercado Pago ya conectado se
 * va directo a elegir la máquina, y con la API key de TUU ya guardada no se
 * vuelve a pegar (es una por negocio, no una por máquina).
 *
 * `forma` es con qué puerta apretó el dueño en la tarjeta de la marca. Por
 * defecto el botón, que es la de siempre.
 */
export function pasoAlElegir(
  marca: MarcaConectable,
  conexiones: readonly ConexionDeMaquinas[],
  forma: FormaDeConectar = 'boton',
): PasoDelAsistente {
  if (marca === 'mercadopago') {
    const vigente = conexionVigente(conexiones, 'mercadopago')
    if (vigente !== null) return { paso: 'mp-maquina', conexionId: vigente.id }
    const habia = conexionConProblemas(conexiones, 'mercadopago') !== null
    if (forma === 'credencial') return { paso: 'mp-credencial', motivo: habia ? 'cambiar' : 'nueva' }
    return { paso: 'mp-cuenta', motivo: habia ? 'vencida' : 'nueva' }
  }
  if (marca === 'getnet' || marca === 'transbank') {
    // No hay credencial que pueda vencer: la que esté conectada sirve, y si no
    // hay, el paso la crea de un toque.
    return { paso: 'agente', marca, conexionId: conexionVigente(conexiones, marca)?.id ?? null }
  }
  const vigente = conexionVigente(conexiones, 'tuu')
  if (vigente !== null) return { paso: 'tuu-espacio', conexionId: vigente.id, claveMala: false }
  return { paso: 'tuu-espacio', conexionId: null, claveMala: conexionConProblemas(conexiones, 'tuu') !== null }
}

/**
 * CÓMO VOLVIÓ DE MERCADO PAGO, leído de la dirección.
 *
 * El backend redirige a `/configuracion?pestana=maquinas&conexion=ok|error`.
 * Cualquier otra cosa es que no se viene volviendo de ahí.
 */
export function vueltaDeMercadoPago(busqueda: string): 'ok' | 'error' | null {
  const valor = new URLSearchParams(busqueda).get(VUELTA_DE_MERCADO_PAGO.parametro)
  return valor === 'ok' || valor === 'error' ? valor : null
}

/**
 * La dirección sin el resultado de la vuelta, para limpiarla apenas se leyó:
 * recargar la página no tiene que volver a abrir el asistente ni repetir un
 * error que ya se vio. La pestaña se queda.
 */
export function busquedaSinLaVuelta(busqueda: string): string {
  const parametros = new URLSearchParams(busqueda)
  parametros.delete(VUELTA_DE_MERCADO_PAGO.parametro)
  const texto = parametros.toString()
  return texto === '' ? '' : `?${texto}`
}

/**
 * DÓNDE SIGUE AL VOLVER. Con "ok" y la cuenta conectada, directo a elegir la
 * máquina: es el paso que el dueño estaba haciendo. Un "ok" sin conexión
 * conectada no se le cree a la dirección (manda lo que dice el servidor) y se
 * trata como una conexión que no se completó.
 */
export function pasoAlVolverDeMercadoPago(
  vuelta: 'ok' | 'error',
  conexiones: readonly ConexionDeMaquinas[],
): PasoDelAsistente {
  const vigente = conexionVigente(conexiones, 'mercadopago')
  if (vuelta === 'ok' && vigente !== null) return { paso: 'mp-maquina', conexionId: vigente.id }
  return { paso: 'mp-cuenta', motivo: 'volvio-con-error' }
}

/** El número que se prende arriba: Tu máquina, Conectarla, Probarla. */
export function numeroDelPaso(paso: PasoDelAsistente): 1 | 2 | 3 {
  switch (paso.paso) {
    case 'elegir':
      return 1
    case 'mp-cuenta':
    case 'mp-credencial':
    case 'mp-maquina':
    case 'tuu-espacio':
    case 'tuu-maquina':
    case 'agente':
    case 'agente-maquina':
      return 2
    case 'probar':
    case 'lista':
      return 3
  }
}

export const NOMBRES_DE_LOS_PASOS = ['Tu máquina', 'Conectarla', 'Probarla'] as const

/**
 * ADÓNDE LLEVA "VOLVER". `null` es cerrar el asistente.
 *
 * Desde la prueba no se vuelve atrás: la máquina ya quedó guardada, y volver a
 * "elegir" invitaría a guardarla dos veces.
 *
 * Desde la IP o el puerto se vuelve a elegir, no al agente: con este computador
 * ya emparejado ese paso se salta solo, y volver ahí sería volver adelante.
 */
export function pasoAnterior(paso: PasoDelAsistente): PasoDelAsistente | null {
  switch (paso.paso) {
    case 'elegir':
    case 'probar':
    case 'lista':
      return null
    case 'mp-cuenta':
    case 'mp-credencial':
    case 'mp-maquina':
    case 'tuu-espacio':
    case 'agente':
    case 'agente-maquina':
      return { paso: 'elegir' }
    case 'tuu-maquina':
      return { paso: 'tuu-espacio', conexionId: paso.conexionId, claveMala: false }
  }
}

// ---------------------------------------------------------------------------
// Paso 2 · Getnet y Transbank: el agente del computador de la caja
// ---------------------------------------------------------------------------

/**
 * QUÉ HACER CON EL AGENTE DE ESTE COMPUTADOR, con lo que se sabe de él.
 *
 * `identidad` es lo que contestó el agente, o null si este aparato no está
 * emparejado o el agente no contestó. `registrado` es la llave que el servidor
 * tiene para el local.
 *
 * - `emparejar`: instalar el agente (si falta) y escribir su código.
 * - `reinstalar`: contesta, pero es uno viejo que no firma los cobros.
 * - `registrar`: está emparejado, pero el servidor no tiene su llave (o tiene
 *   la de otro agente). Se registra sin preguntar nada y se sigue.
 * - `seguir`: todo listo, el paso se salta.
 */
export type QueHacerConElAgente = 'emparejar' | 'reinstalar' | 'registrar' | 'seguir'

export function queHacerConElAgente(
  identidad: IdentidadDelAgente | null,
  registrado: { llaveCobros: string } | null,
): QueHacerConElAgente {
  if (identidad === null) return 'emparejar'
  if (identidad.llaveCobros === null || identidad.llaveCobros === '') return 'reinstalar'
  if (registrado === null || registrado.llaveCobros !== identidad.llaveCobros) return 'registrar'
  return 'seguir'
}

/** La IP o el puerto como lo espera el agente: sin espacios, y el puerto COM en mayúscula. */
export function limpiarDireccion(marca: MarcaPorElAgente, texto: string): string {
  const limpia = texto.replace(/\s+/g, '')
  return marca === 'transbank' && /^com/i.test(limpia) ? limpia.toUpperCase() : limpia
}

/** Lo mismo que acepta el servidor (crear-terminal): un nombre o IP en la red, con puerto si hace falta. */
const DIRECCION_EN_LA_RED = /^[A-Za-z0-9][A-Za-z0-9.-]{0,52}(:\d{1,5})?$/
/** COM3 en Windows, /dev/ttyACM0 en otros, o el simulador del agente. */
const PUERTO_DEL_COMPUTADOR = /^(COM\d{1,3}|\/dev\/[A-Za-z0-9._-]{1,40}|tcp:[A-Za-z0-9.-]{1,40}:\d{1,5})$/i

/** Qué tiene de malo la IP o el puerto escrito. Vacío no es un error: todavía no lo escribe. */
export function problemaDeLaDireccion(marca: MarcaPorElAgente, texto: string): string | null {
  const direccion = limpiarDireccion(marca, texto)
  if (direccion === '') return null
  if (marca === 'transbank') {
    return PUERTO_DEL_COMPUTADOR.test(direccion) ? null : 'Escribe el puerto como aparece en la lista, por ejemplo COM3.'
  }
  const ip = direccion.replace(/:\d+$/, '')
  if (/^[\d.]+$/.test(ip)) {
    const partes = ip.split('.')
    if (partes.length !== 4 || partes.some((p) => p === '' || Number(p) > 255)) {
      return 'Son cuatro números separados por puntos, como 192.168.1.50.'
    }
    return null
  }
  return DIRECCION_EN_LA_RED.test(direccion) ? null : 'Escríbela como aparece en la máquina, por ejemplo 192.168.1.50.'
}

/** El puerto que se propone: si el computador tiene uno solo, es ese; con varios, que elija. */
export function puertoPorDefecto(puertos: readonly string[] | null): string {
  return puertos !== null && puertos.length === 1 ? puertos[0] : ''
}

/** El servidor no aceptó la IP o el puerto: el aviso va al lado del campo y no abajo. Se reconoce por el código. */
export const DIRECCION_INVALIDA = 'DIRECCION_DE_LA_MAQUINA_INVALIDA'

export function esLaDireccionInvalida(error: unknown): boolean {
  return detalleDelError(error).codigo === DIRECCION_INVALIDA
}

/** Cómo se muestra a dónde le habla el agente: "IP 192.168.1.50", "puerto COM3". `null` en las otras marcas. */
export function textoDeLaDireccion(proveedor: ProveedorDeMaquina | string, serial: string): string | null {
  if (proveedor === 'getnet') return `IP ${serial}`
  if (proveedor === 'transbank') return `puerto ${serial}`
  return null
}

// ---------------------------------------------------------------------------
// Paso 2: los datos de la máquina
// ---------------------------------------------------------------------------

/** "Caja 1", o la primera que no esté usada. El dueño la cambia si quiere. */
export function nombreSugerido(maquinas: readonly { nombre: string }[]): string {
  const usados = new Set(maquinas.map((m) => m.nombre.trim().toLowerCase()))
  let numero = 1
  while (usados.has(`caja ${numero}`)) numero++
  return `Caja ${numero}`
}

/**
 * La serie como la espera el proveedor. Se copia mirando la máquina o una
 * etiqueta, así que llega con espacios y en minúscula.
 */
export function limpiarSerie(texto: string): string {
  return texto.replace(/\s+/g, '').toUpperCase()
}

/** Qué tiene de malo la serie escrita. Vacía no es un error: todavía no la escribe. */
export function problemaDeLaSerie(texto: string): string | null {
  const serie = limpiarSerie(texto)
  if (serie === '') return null
  if (!/^[A-Z0-9]+$/.test(serie)) return 'Escribe solo letras y números, como aparece en la máquina.'
  if (serie.length < 6) return 'Parece incompleta: revisa que esté entera.'
  if (serie.length > 60) return 'Es demasiado larga para ser la serie de una máquina.'
  return null
}

/**
 * La credencial pegada desde el celular, el panel del proveedor o el correo trae
 * saltos de línea y espacios. Eso es todo lo que se limpia: la forma exacta la
 * conoce el proveedor.
 */
export function limpiarCredencial(texto: string): string {
  return texto.replace(/\s+/g, '')
}

/**
 * La API key pegada desde el celular o el correo trae saltos de línea y
 * espacios. No se valida más que eso: su forma la conoce TUU, y si está mala la
 * prueba lo dice en palabras (M2-CA2).
 */
export function limpiarApiKey(texto: string): string {
  return limpiarCredencial(texto)
}

/**
 * QUÉ TIENE DE MALO LA CREDENCIAL PEGADA, antes de mandarla.
 *
 * Solo se atajan los dos errores que se cometen de verdad y que el servidor
 * contestaría con un rechazo seco: pegar la credencial de prueba en vez de la de
 * producción (Mercado Pago las muestra una al lado de la otra, y la de prueba
 * empieza con TEST) y pegarla cortada, porque es larga y al copiarla del panel
 * se queda la mitad. Lo demás lo dice el proveedor, que es el que sabe.
 *
 * Vacía no es un error: todavía no la pegó.
 */
export function problemaDeLaCredencial(texto: string): string | null {
  const credencial = limpiarCredencial(texto)
  if (credencial === '') return null
  if (/^TEST-/i.test(credencial)) {
    return 'Esa es la llave de prueba. En el panel entra a Credenciales de producción y copia el Access Token.'
  }
  if (credencial.length < 20) return 'Parece incompleta: cópiala entera, sin cortar el final.'
  return null
}

/** Lo que falta para poder guardar la credencial, en palabras. */
export function loQueFaltaParaLaCredencial(texto: string): string | null {
  if (limpiarCredencial(texto) === '') return 'Pega la llave de la máquina para seguir.'
  return problemaDeLaCredencial(texto)
}

/**
 * DÓNDE SACA EL DUEÑO LA CREDENCIAL DE MERCADO PAGO. Dos líneas y en el orden en
 * que se hace: es un panel que no conoce, y una sola frase larga se pierde.
 *
 * Tiene que ser la cuenta de la máquina. Con la credencial de otra cuenta el
 * listado llega vacío y parece que la máquina no existiera.
 */
export const DONDE_SACAR_LA_CREDENCIAL: readonly string[] = [
  'Entra al panel de Mercado Pago con la misma cuenta de tu máquina, anda a Tus integraciones y abre tu aplicación.',
  // "Credenciales de producción" y "Access Token" se quedan: son los nombres que
  // el dueño va a leer en el panel de Mercado Pago, y por ellos lo encuentra.
  'Ahí entra a Credenciales de producción y copia el Access Token: esa es la llave de la máquina.',
]

/** Lo que nadie le avisa y después duele: esta llave no se renueva sola. */
export const LA_CREDENCIAL_NO_SE_RENUEVA =
  'Esta llave no se renueva sola. Si la vuelves a generar en Mercado Pago, la de acá deja de servir y tienes que pegar la nueva.'

/**
 * LO QUE FALTA PARA GUARDAR LA MÁQUINA, en palabras. El botón se apaga y esta
 * frase dice por qué: un botón apagado y mudo deja a la persona adivinando.
 *
 * Mercado Pago: la máquina se elige de su lista, así que la serie no se revisa
 * (la escribió Mercado Pago), pero una en modo normal no se guarda hasta
 * pasarla a integrado: guardada así, la prueba falla y no se entiende por qué.
 *
 * TUU: la serie la escribe el dueño mirando la máquina, y ahí sí se revisa.
 */
export type DatosParaGuardar =
  | {
      proveedor: 'mercadopago'
      elegida: { serial: string; modo: 'integrado' | 'normal' } | null
      yaPasadaAIntegrado: boolean
      nombre: string
      sucursalId: string
    }
  | { proveedor: 'tuu'; serieEscrita: string; nombre: string; sucursalId: string }
  /** Getnet con su IP en el wifi del local, Transbank con su puerto en el computador. */
  | { proveedor: MarcaPorElAgente; direccionEscrita: string; nombre: string; sucursalId: string }

export function loQueFaltaParaGuardar(datos: DatosParaGuardar): string | null {
  if (datos.proveedor === 'mercadopago') {
    if (datos.elegida === null) return 'Elige una máquina.'
    if (datos.elegida.modo === 'normal' && !datos.yaPasadaAIntegrado) return 'Primero pásala a modo integrado.'
  } else if ('direccionEscrita' in datos) {
    if (limpiarDireccion(datos.proveedor, datos.direccionEscrita) === '') {
      return datos.proveedor === 'getnet' ? 'Escribe la IP de la máquina.' : 'Elige el puerto de la máquina.'
    }
    const problema = problemaDeLaDireccion(datos.proveedor, datos.direccionEscrita)
    if (problema !== null) return problema
  } else {
    if (limpiarSerie(datos.serieEscrita) === '') return 'Escribe la serie de la máquina.'
    const problema = problemaDeLaSerie(datos.serieEscrita)
    if (problema !== null) return problema
  }
  if (datos.nombre.trim() === '') return 'Ponle un nombre, como Caja 1.'
  if (datos.sucursalId === '') return 'Elige en qué local está.'
  return null
}

/**
 * EL LOCAL QUE SE PROPONE. Con uno solo no hay nada que preguntar; con varios,
 * el local donde está parada la sesión; y si está mirando todos, ninguno: que
 * elija, porque adivinar deja la máquina cobrando en el turno de otro local.
 */
export function localPorDefecto(
  locales: readonly { id: string; activa: boolean }[],
  localDeLaSesion: string | null,
): string {
  const abiertos = locales.filter((l) => l.activa)
  if (abiertos.length === 1) return abiertos[0].id
  if (localDeLaSesion !== null && abiertos.some((l) => l.id === localDeLaSesion)) return localDeLaSesion
  return ''
}

/**
 * La dirección de Mercado Pago que devolvió el servidor, si es una dirección.
 * Mandar el navegador a cualquier otra cosa lo deja en una página en blanco.
 */
export function direccionDeMercadoPago(respuesta: { url?: unknown } | null | undefined): string | null {
  const url = respuesta?.url
  return typeof url === 'string' && /^https?:\/\/\S+$/.test(url) ? url : null
}

// ---------------------------------------------------------------------------
// Paso 3: probar
// ---------------------------------------------------------------------------

/** Cada cuánto se pregunta por el cobro de prueba. Es una lectura: repetirla no mueve plata. */
export const PREGUNTAR_CADA_MS = 3000
/** Desde cuándo se ofrece la ayuda de "¿no aparece nada en la máquina?". */
export const AYUDA_DESDE_SEGUNDOS = 45
/** Pasado esto se deja de esperar y se dice que la máquina no contestó. */
export const ESPERA_MAXIMA_SEGUNDOS = 180

export type LecturaDeLaPrueba =
  /** TUU mandó el cobro de prueba: hay que seguirlo. */
  | { tipo: 'siguiendo'; intentoId: string }
  | { tipo: 'esperando'; mostrarAyuda: boolean }
  | { tipo: 'paso'; titulo: string; detalle: string }
  /** La conexión funciona, pero el dueño aprobó el cobro de prueba en vez de rechazarlo. */
  | { tipo: 'se-cobro'; titulo: string; detalle: string }
  | { tipo: 'no-paso'; titulo: string; detalle: string; revisar: readonly string[] }

/** Qué revisar cuando la prueba no pasa, según la máquina. Corto y en el orden en que conviene mirar. */
export const QUE_REVISAR: Record<ProveedorDeMaquina, readonly string[]> = {
  mercadopago: [
    'Que la máquina esté prendida y con internet.',
    'Que esté en modo integrado. Si recién la cambiaste, reiníciala.',
    'Que sea de la misma cuenta de Mercado Pago que conectaste.',
  ],
  tuu: [
    'Que la llave de la máquina esté copiada entera.',
    'Que el Modo Integración esté activo en espacio.haulmer.com y en la máquina.',
    'Que la serie esté bien escrita.',
    'Que la máquina esté prendida y con internet.',
  ],
  simulado: ['Que la máquina de prueba siga conectada.'],
  getnet: [
    'Que estés en el computador de la caja, con el agente instalado.',
    'Que la máquina esté prendida y en el mismo wifi que el computador.',
    'Que la IP esté bien escrita: aparece en la configuración de red de la máquina.',
    'Que Getnet la haya dejado en modo integrado.',
  ],
  transbank: [
    'Que estés en el computador de la caja, con el agente instalado.',
    'Que el cable de la máquina esté enchufado a este computador.',
    'Que el puerto sea el de la máquina.',
    'Que Transbank la tenga en modo POS Integrado.',
  ],
}

function queRevisar(proveedor: ProveedorDeMaquina | string): readonly string[] {
  return QUE_REVISAR[proveedor as ProveedorDeMaquina] ?? ['Que la máquina esté prendida y con internet.']
}

/**
 * Mientras se espera el cobro de prueba de TUU y no aparece nada. La API key no
 * está en la lista: si estuviera mala, TUU ya habría rechazado el cobro.
 */
export const SI_NO_APARECE_EN_LA_MAQUINA: readonly string[] = [
  'Que el Modo Integración esté activo en la máquina: app Pago, menú, Modo Integración.',
  'Que la serie esté bien escrita.',
  'Que la máquina esté prendida y con internet.',
]

/**
 * LO QUE SE LE DICE CON LA RESPUESTA DE "PROBAR".
 *
 * Mercado Pago contesta al tiro: pasó o no pasó, y Getnet y Transbank también,
 * porque las prueba el agente desde el computador de la caja sin cobrar nada
 * (el servidor no llega a ellas). TUU manda un cobro de prueba y
 * devuelve el intento, que se sigue hasta que el dueño lo rechaza en la máquina.
 * Un `ok: false` manda sobre todo lo demás, aunque venga un intento: lo que el
 * servidor ya sabe que falló no se sigue esperando.
 */
export function lecturaDeLaPrueba(
  resultado: ResultadoDeLaPrueba,
  maquina: { nombre: string; proveedor: ProveedorDeMaquina | string },
): LecturaDeLaPrueba {
  const detalle = resultado.detalle?.trim() ?? ''
  if (!resultado.ok) {
    return {
      tipo: 'no-paso',
      titulo: 'La prueba no pasó',
      detalle: detalle !== '' ? detalle : 'No pudimos confirmar la máquina.',
      revisar: queRevisar(maquina.proveedor),
    }
  }
  if (typeof resultado.intentoId === 'string' && resultado.intentoId !== '') {
    return { tipo: 'siguiendo', intentoId: resultado.intentoId }
  }
  return {
    tipo: 'paso',
    titulo: `${maquina.nombre} está lista para cobrar`,
    detalle:
      detalle !== ''
        ? detalle
        : maquina.proveedor === 'getnet' || maquina.proveedor === 'transbank'
          ? 'La máquina contesta desde este computador y está en modo integrado.'
          : 'La máquina está en tu cuenta y en modo integrado.',
  }
}

/**
 * SI EL COBRO DE PRUEBA LLEGÓ A LA MÁQUINA, acumulado entre consultas.
 *
 * Importa para no confundir dos rechazos que se ven iguales: el que el dueño
 * hizo en la máquina (la conexión funciona) y el de TUU al no aceptar la API
 * key, que ni siquiera salió (la conexión no funciona). Un cobro que alguna vez
 * estuvo `en_terminal`, o que se cancela en la máquina, llegó.
 */
export function llegoALaMaquina(antes: boolean, cobro: Pick<CobroSeguido, 'estado' | 'dondeCancelar'>): boolean {
  return antes || cobro.estado === 'en_terminal' || cobro.dondeCancelar === 'en_la_maquina'
}

/** Lo que se muestra mientras se sigue el cobro de prueba de TUU, con cada respuesta. */
export function lecturaDelCobroDePrueba(
  seguimiento: {
    estado: string
    llegoALaMaquina: boolean
    segundos: number
    motivo?: string | null
  },
  maquina: { nombre: string },
): LecturaDeLaPrueba {
  const motivo = seguimiento.motivo?.trim() ?? ''
  switch (seguimiento.estado) {
    case 'aprobado':
      return {
        tipo: 'se-cobro',
        titulo: 'La máquina funciona, pero el cobro de prueba se aprobó',
        detalle: 'Ese cobro fue real. Anúlalo en la máquina.',
      }
    case 'rechazado':
    case 'cancelado':
      if (seguimiento.llegoALaMaquina) {
        return {
          tipo: 'paso',
          titulo: `${maquina.nombre} está lista para cobrar`,
          detalle: 'La máquina recibió el cobro de prueba y no se cobró nada.',
        }
      }
      return {
        tipo: 'no-paso',
        titulo: 'El cobro de prueba no llegó a la máquina',
        detalle: motivo !== '' ? motivo : 'TUU no aceptó el cobro.',
        revisar: QUE_REVISAR.tuu,
      }
    case 'expirado':
      return noContesto()
    default:
      // pendiente, en_terminal, sin_respuesta, o un estado que esta pantalla
      // todavía no conoce: se sigue esperando, hasta el tope.
      if (seguimiento.segundos >= ESPERA_MAXIMA_SEGUNDOS) return noContesto()
      return { tipo: 'esperando', mostrarAyuda: seguimiento.segundos >= AYUDA_DESDE_SEGUNDOS }
  }
}

function noContesto(): LecturaDeLaPrueba {
  return {
    tipo: 'no-paso',
    titulo: 'La máquina no contestó',
    detalle: 'Si el cobro de prueba aparece en la máquina, recházalo.',
    revisar: QUE_REVISAR.tuu,
  }
}

// ---------------------------------------------------------------------------
// La lista: cómo se ve cada máquina y cada cuenta
// ---------------------------------------------------------------------------

export interface EstadoParaMostrar {
  texto: string
  tono: 'green' | 'gray' | 'amber' | 'red'
  /** Qué hacer, cuando hay algo que hacer. */
  ayuda: string | null
}

/** El nombre de la cuenta: "Mercado Pago", "TUU". */
export function nombreDelProveedor(proveedor: ProveedorDeMaquina | string): string {
  if (proveedor === 'mercadopago') return 'Mercado Pago'
  if (proveedor === 'tuu') return 'TUU'
  if (proveedor === 'simulado') return 'Máquina de prueba'
  if (proveedor === 'getnet') return 'Getnet'
  if (proveedor === 'transbank') return 'Transbank'
  return proveedor
}

/** El nombre de la máquina: "Mercado Pago Point", "TUU". */
export function nombreDeLaMarca(proveedor: ProveedorDeMaquina | string): string {
  if (proveedor === 'mercadopago') return 'Mercado Pago Point'
  if (proveedor === 'simulado') return 'Simulada'
  return nombreDelProveedor(proveedor)
}

/**
 * "Point Smart 2" y no "Point Point Smart 2": Mercado Pago a veces ya trae la
 * palabra en el modelo.
 */
export function nombreDelModelo(modelo: string): string {
  const limpio = modelo.trim()
  if (limpio === '') return 'Point'
  return /^point\b/i.test(limpio) ? limpio : `Point ${limpio}`
}

/**
 * EL ESTADO DE UNA MÁQUINA, con lo que hay que hacer. Una máquina encendida no
 * cobra si su cuenta venció o se desconectó, y eso es lo que el dueño necesita
 * ver primero: "encendida" a secas le diría que todo está bien.
 */
export function estadoDeLaMaquina(maquina: Maquina, conexiones: readonly ConexionDeMaquinas[]): EstadoParaMostrar {
  if (!maquina.activa) return { texto: 'Apagada', tono: 'gray', ayuda: 'No recibe cobros.' }
  const conexion = conexiones.find((c) => c.id === maquina.conexionId)
  const cuenta = nombreDelProveedor(maquina.proveedor)
  if (conexion === undefined) {
    return { texto: 'Sin cuenta conectada', tono: 'amber', ayuda: `Vuelve a conectar la cuenta de ${cuenta}.` }
  }
  if (conexion.estado === 'vencida') {
    return { texto: 'Conexión vencida', tono: 'amber', ayuda: `Vuelve a conectar la cuenta de ${cuenta}.` }
  }
  if (conexion.estado === 'con_error') {
    return { texto: 'Con problemas', tono: 'red', ayuda: 'Revisa la cuenta conectada y prueba la máquina.' }
  }
  return { texto: 'Lista para cobrar', tono: 'green', ayuda: null }
}

export function estadoDeLaConexion(conexion: ConexionDeMaquinas): EstadoParaMostrar {
  const porCredencial = conexion.conectadaPor === 'credencial'
  if (conexion.estado === 'conectada') return { texto: 'Conectada', tono: 'green', ayuda: null }
  if (conexion.estado === 'vencida') {
    return {
      texto: 'Vencida',
      tono: 'amber',
      ayuda: porCredencial
        ? 'Pega la llave de la máquina de nuevo para seguir cobrando.'
        : 'Vuelve a conectarla para seguir cobrando.',
    }
  }
  if (conexion.proveedor === 'tuu') {
    return { texto: 'Con problemas', tono: 'red', ayuda: 'La llave de la máquina no está funcionando. Pega una nueva.' }
  }
  return {
    texto: 'Con problemas',
    tono: 'red',
    ayuda: porCredencial ? 'La llave de la máquina no está funcionando. Pega una nueva.' : 'Vuelve a conectarla.',
  }
}

/**
 * CÓMO QUEDÓ CONECTADA ESA CUENTA, en la línea chica de la tarjeta.
 *
 * Importa saberlo: la que se hizo pegando la credencial no se renueva sola, así
 * que cuando deje de servir lo que hay que hacer no es apretar el botón, es
 * pegar una nueva. Un backend viejo no lo manda y entonces no se dice nada,
 * antes que inventarlo.
 */
export function comoQuedoConectada(conectadaPor: FormaDeConectar | undefined): string | null {
  if (conectadaPor === 'boton') return 'conectada con el botón'
  if (conectadaPor === 'credencial') return 'conectada con la llave que pegaste'
  return null
}

/**
 * LA LÍNEA CHICA DE UNA CUENTA CONECTADA: con qué cuenta quedó, cuántas máquinas
 * tiene y cómo se conectó. Lo que el proveedor no dice no se muestra vacío.
 *
 * CÓMO SE CONECTÓ SE DICE SOLO DONDE HAY DOS PUERTAS, o sea en Mercado Pago. TUU
 * se conecta pegando su clave y de ninguna otra forma: ahí la línea ya dice "Llave
 * de la máquina guardada", y agregarle "conectada con la llave que pegaste" es decir
 * lo mismo dos veces en la misma línea.
 */
export function detalleDeLaConexion(
  conexion: Pick<ConexionDeMaquinas, 'proveedor' | 'cuenta' | 'conectadaPor'>,
  cuantasMaquinas: number,
): string {
  const cuenta =
    conexion.cuenta ??
    (conexion.proveedor === 'tuu'
      ? 'Llave de la máquina guardada'
      : conexion.proveedor === 'getnet' || conexion.proveedor === 'transbank'
        ? 'Por el computador de la caja'
        : 'Cuenta conectada')
  const como = conexion.proveedor === 'mercadopago' ? comoQuedoConectada(conexion.conectadaPor) : null
  return [cuenta, textoDeCuantas(cuantasMaquinas), como]
    .filter((parte): parte is string => parte !== null)
    .join(' · ')
}

/**
 * ADÓNDE LLEVA "VOLVER A CONECTAR" UNA CUENTA DE MERCADO PAGO: por donde se
 * conectó la primera vez. Mandar al botón a quien conectó pegando la credencial
 * lo deja frente a la pantalla de Mercado Pago que justamente no le sirve.
 */
/**
 * Cómo se llama el botón de volver a conectar, según por dónde se conectó. En la
 * lista va corto, porque la fila ya dice de qué cuenta se está hablando;
 * `conLaMarca` es para el aviso del asistente, donde el botón está suelto.
 */
export function textoDeVolverAConectar(
  conexion: Pick<ConexionDeMaquinas, 'conectadaPor'>,
  conLaMarca = false,
): string {
  if (conexion.conectadaPor === 'credencial') return 'Pegar una llave nueva'
  return conLaMarca ? 'Volver a conectar Mercado Pago' : 'Volver a conectar'
}

export function pasoAlVolverAConectar(
  conexion: Pick<ConexionDeMaquinas, 'conectadaPor'>,
): PasoDelAsistente {
  if (conexion.conectadaPor === 'credencial') return { paso: 'mp-credencial', motivo: 'cambiar' }
  return { paso: 'mp-cuenta', motivo: 'vencida' }
}

/** Primero las que cobran, después las apagadas; dentro de cada grupo, por nombre. */
export function ordenarMaquinas<T extends Pick<Maquina, 'activa' | 'nombre'>>(maquinas: readonly T[]): T[] {
  return [...maquinas].sort((a, b) => {
    if (a.activa !== b.activa) return a.activa ? -1 : 1
    return a.nombre.localeCompare(b.nombre, 'es', { numeric: true })
  })
}

/** Lo que pasa al desconectar una cuenta, dicho antes de apretar. */
export function textoAlDesconectar(cuantasMaquinas: number): string {
  if (cuantasMaquinas === 0) return 'Lo que ya cobraste queda como está.'
  if (cuantasMaquinas === 1) return 'Su máquina se apaga y deja de cobrar. Lo que ya cobró queda como está.'
  return `Sus ${cuantasMaquinas} máquinas se apagan y dejan de cobrar. Lo que ya cobraron queda como está.`
}

/** "Sin máquinas", "1 máquina", "3 máquinas". */
export function textoDeCuantas(cuantasMaquinas: number): string {
  if (cuantasMaquinas === 0) return 'Sin máquinas'
  return cuantasMaquinas === 1 ? '1 máquina' : `${cuantasMaquinas} máquinas`
}

/**
 * LO QUE CAMBIÓ AL EDITAR, y nada más: el PATCH es parcial y mandar lo que no
 * cambió no aporta. `null` es que no hay nada que guardar.
 */
export function cambiosDeLaMaquina(
  maquina: Pick<Maquina, 'nombre' | 'sucursalId'>,
  editado: { nombre: string; sucursalId: string },
): { nombre?: string; sucursalId?: string } | null {
  const cambios: { nombre?: string; sucursalId?: string } = {}
  const nombre = editado.nombre.trim()
  if (nombre !== '' && nombre !== maquina.nombre) cambios.nombre = nombre
  if (editado.sucursalId !== '' && editado.sucursalId !== maquina.sucursalId) cambios.sucursalId = editado.sucursalId
  return Object.keys(cambios).length === 0 ? null : cambios
}

// ---------------------------------------------------------------------------
// Este equipo (D6)
// ---------------------------------------------------------------------------

/**
 * DÓNDE SE ANOTA CON QUÉ MÁQUINA COBRA ESTE COMPUTADOR, uno por local (PRD
 * §13.5). El punto de venta lee esta misma clave para mandar el cobro sin
 * preguntarle nada al cajero. El valor es el id de la máquina, sin más.
 */
export function claveDeEsteEquipo(sucursalId: string): string {
  return `gestio.maquina.${sucursalId}`
}

/** Lo mínimo del `localStorage` que se usa, para poder probarlo sin navegador. */
export interface AlmacenDelEquipo {
  getItem(clave: string): string | null
  setItem(clave: string, valor: string): void
  removeItem(clave: string): void
}

/**
 * El `localStorage` del navegador, si se puede usar. En una ventana privada de
 * algunos navegadores tocarlo tira un error: ahí se sigue sin recordar nada.
 */
function almacenDelNavegador(): AlmacenDelEquipo | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage
  } catch {
    return null
  }
}

/** El id de la máquina con la que cobra este equipo en ese local, o `null`. */
export function maquinaDeEsteEquipo(
  sucursalId: string,
  almacen: AlmacenDelEquipo | null = almacenDelNavegador(),
): string | null {
  try {
    return almacen?.getItem(claveDeEsteEquipo(sucursalId)) ?? null
  } catch {
    return null
  }
}

/** "Usar en este equipo". Devuelve si quedó anotado. */
export function usarEnEsteEquipo(
  sucursalId: string,
  maquinaId: string,
  almacen: AlmacenDelEquipo | null = almacenDelNavegador(),
): boolean {
  try {
    if (almacen === null) return false
    almacen.setItem(claveDeEsteEquipo(sucursalId), maquinaId)
    return true
  } catch {
    return false
  }
}

/**
 * Cuando la máquina se cambia de local, este equipo deja de cobrar con ella en
 * el local de antes: si no, el punto de venta de ese local le mandaría el cobro
 * a una máquina que ya no está ahí.
 */
export function olvidarEnEsteEquipo(
  sucursalId: string,
  maquinaId: string,
  almacen: AlmacenDelEquipo | null = almacenDelNavegador(),
): void {
  try {
    if (almacen !== null && almacen.getItem(claveDeEsteEquipo(sucursalId)) === maquinaId) {
      almacen.removeItem(claveDeEsteEquipo(sucursalId))
    }
  } catch {
    /* sin almacén no hay nada que olvidar */
  }
}

// ---------------------------------------------------------------------------
// El aviso tributario (M2-RF8)
// ---------------------------------------------------------------------------

/** El servicio del SII donde se declara el modelo de emisión de boletas. */
export const DECLARAR_EN_EL_SII = 'https://www.sii.cl/servicios_online/3532-.html'
export const ESPACIO_DE_TRABAJO_TUU = 'https://espacio.haulmer.com'

export interface AvisoTributario {
  titulo: string
  texto: string
  comoDeclarar: string
  /** Solo TUU: Haulmer también tiene que saber el modelo, o su máquina emite igual. */
  avisarleAHaulmer: string | null
}

/**
 * EL AVISO DEL SII, en simple. La máquina también puede dar un comprobante que
 * vale como boleta; si HiGestio emite la boleta y el negocio no declaró que
 * siempre emite, la venta queda registrada dos veces.
 */
export function avisoTributario(proveedor: ProveedorDeMaquina | string): AvisoTributario {
  return {
    titulo: 'Un aviso del SII antes de cobrar',
    texto:
      'Tu máquina también puede dar comprobante. Para no registrar la venta dos veces, tu negocio tiene que estar declarado ante el SII como que siempre emite boleta.',
    comoDeclarar:
      'En el SII entra a Boleta de Ventas y Servicios Electrónica, Declaración de modelo de emisión, y elige que siempre emites boleta aunque recibas un pago electrónico.',
    avisarleAHaulmer:
      proveedor === 'tuu'
        ? 'Y avísale a Haulmer tu modelo de emisión: en espacio.haulmer.com entra a Documentos electrónicos, Configuración, Declaración de modelo de emisión de boletas.'
        : null,
  }
}

// ---------------------------------------------------------------------------
// Cuando el servidor no contesta lo esperado
// ---------------------------------------------------------------------------

/**
 * ¿LA RUTA TODAVÍA NO EXISTE EN EL SERVIDOR?
 *
 * El backend de esta pantalla se construye en paralelo, y mientras no esté
 * desplegado la pestaña no puede romperse: tiene que decir que se está
 * habilitando. Una ruta que no existe contesta 404 con el texto de Nest
 * ("Cannot GET /pagos-pos/conexiones"), o sin texto, que el cliente traduce a su
 * frase de 404.
 *
 * Se mira el texto porque `api/client.ts` entrega el error ya traducido y sin el
 * código HTTP. Un 404 de algo que sí existe (una máquina que se borró) viene con
 * su propio mensaje en castellano y NO cae acá: ese es un error de verdad.
 */
export function seEstaHabilitando(mensaje: string | null | undefined): boolean {
  if (mensaje === null || mensaje === undefined) return false
  return /^Cannot (GET|POST|PUT|PATCH|DELETE) \//.test(mensaje) || mensaje === mensajeDeRespuesta(404, undefined)
}

export const TEXTO_SE_ESTA_HABILITANDO = 'Esta parte todavía se está habilitando. Prueba de nuevo en unos días.'

/** El mensaje de un error para mostrarlo en la pantalla del asistente. */
export function mensajeDelError(error: unknown, siNoSeSabe: string): string {
  if (!(error instanceof Error)) return siNoSeSabe
  return seEstaHabilitando(error.message) ? TEXTO_SE_ESTA_HABILITANDO : error.message
}

/**
 * LO QUE SE LE DICE CUANDO NO SE PUDO GUARDAR LA CREDENCIAL.
 *
 * El caso que importa es que el proveedor la rechace: ahí no hay nada roto, se
 * pegó algo que no sirve, y lo que corresponde es dejar el campo como está para
 * que la pegue de nuevo. Eso se reconoce por el código del cuerpo
 * (`CREDENCIAL_RECHAZADA`), que es contrato, y no por el texto.
 *
 * EL TÍTULO NO REPITE EL MENSAJE DEL SERVIDOR. El del rechazo viene redactado
 * para el dueño y empieza nombrando al proveedor ("Mercado Pago no aceptó esa
 * credencial: copia el Access Token de producción de tu cuenta"), así que un
 * título que dijera lo mismo dejaba el aviso diciendo dos veces la misma frase,
 * una debajo de la otra. El título dice qué pasó y el mensaje qué hacer.
 */
export function lecturaDelErrorDeLaCredencial(error: unknown): {
  titulo: string
  detalle: string
  /** La rechazó el proveedor: se queda en el paso y la vuelve a pegar. */
  rechazada: boolean
} {
  if (detalleDelError(error).codigo === CREDENCIAL_RECHAZADA) {
    const dicho = error instanceof Error ? error.message.trim() : ''
    return {
      titulo: 'Esa llave no sirve',
      detalle:
        dicho !== ''
          ? dicho
          : 'Copia de nuevo el Access Token de producción de tu cuenta de Mercado Pago (es la llave de la máquina) y pégalo.',
      rechazada: true,
    }
  }
  if (error instanceof SinConexionError) {
    return { titulo: 'No pudimos conectarnos', detalle: error.message, rechazada: false }
  }
  return {
    titulo: 'No pudimos guardar la llave de la máquina',
    detalle: mensajeDelError(error, 'Prueba de nuevo en un rato.'),
    rechazada: false,
  }
}

/**
 * CUANDO NO SE PUEDE ABRIR MERCADO PAGO. En una instalación sin las credenciales
 * de Mercado Pago el botón no puede llevar a ningún lado, y eso se dice sin
 * romper: qué pasó y que la TUU se puede conectar igual.
 */
export function lecturaDelErrorDeMercadoPago(error: unknown): { titulo: string; detalle: string } {
  if (error instanceof SinConexionError) {
    return { titulo: 'No pudimos conectarnos', detalle: error.message }
  }
  if (error instanceof ErrorDelSistemaError) {
    return {
      titulo: 'Mercado Pago no está disponible por ahora',
      detalle: 'Prueba de nuevo en un rato. Si tienes una TUU, puedes conectarla igual.',
    }
  }
  if (error instanceof Error && seEstaHabilitando(error.message)) {
    return {
      titulo: 'Mercado Pago todavía se está habilitando',
      detalle: 'Pronto vas a poder conectarla desde acá. Si tienes una TUU, puedes conectarla igual.',
    }
  }
  return {
    titulo: 'No pudimos abrir Mercado Pago',
    detalle: error instanceof Error ? error.message : 'Prueba de nuevo en un rato.',
  }
}
