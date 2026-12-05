import type { CobroEnMaquina, DondeCancelar } from '../api/cobro-integrado'
import { avisoDeEmision, esVentaVigente } from './estado-venta'

/**
 * LA PANTALLA DE ESPERA DEL COBRO CON LA MÁQUINA.
 *
 * Es lo que mira el cajero con una fila de cinco personas: apretó Tarjeta y mira
 * la máquina. Por eso cada fase dice en palabras grandes qué pasa y qué hacer, y
 * ofrece solo los botones que tienen sentido en ese momento.
 *
 * Todo lo que decide vive acá, sin pantalla y sin servidor, para poder probar
 * cada transición. El componente dibuja `loQueSeVe` y el hook hace las llamadas.
 *
 * LA REGLA QUE MANDA SOBRE TODAS (principio 4 del PRD): ante la duda, mirar la
 * máquina y nunca volver a cobrar a ciegas. Mientras el cobro esté vivo o no se
 * sepa si el cliente pagó, la pantalla NO ofrece intentar de nuevo, cobrar de
 * otra forma ni cobrar a mano.
 */

export type Fase =
  /** No hay cobro con la máquina: el mostrador de siempre. */
  | 'cerrada'
  /** "Mandando a la máquina": todavía no llega, se puede cancelar acá. */
  | 'mandando'
  /** "El cliente está pagando en la máquina": se cancela en la máquina. */
  | 'en_la_maquina'
  /** No se sabe si pagó: se le pregunta a la persona que mira la máquina. */
  | 'sin_respuesta'
  | 'aprobado'
  /** Terminó sin plata (rechazado, cancelado en la máquina, o "no salió"). */
  | 'rechazado'
  /** El cobro no llegó a existir: la máquina no contesta o el servidor no lo aceptó. */
  | 'no_se_pudo'
  /** Se canceló desde acá: se vuelve sola a la cuenta. */
  | 'cancelado_aqui'

/** La acción que está en curso, para no ofrecer otra encima. */
export type Ocupado = 'cancelando' | 'revisando' | 'volviendo' | null

export interface EstadoDeLaPantalla {
  fase: Fase
  /** El cobro que se está siguiendo. Cambia al intentar de nuevo. */
  intentoId: string | null
  /** El borrador que se está cobrando. */
  ventaId: string | null
  maquinaId: string | null
  maquina: string
  monto: number
  /** 'boleta', 'factura' o 'ticket', para decir qué se está emitiendo. */
  documento: string | null
  /** Lo último que dijo el servidor de este cobro. */
  cobro: CobroEnMaquina | null
  /** El pedido a la máquina todavía no vuelve. */
  enviando: boolean
  /** El servidor ya confirmó que el cobro existe. */
  confirmado: boolean
  ocupado: Ocupado
  /** La última consulta no llegó. Se avisa, pero no cambia la fase: no saber no es un rechazo. */
  sinConexion: boolean
  explicarComoCancelar: boolean
  /** El servidor dijo que ya llegó a la máquina: se cancela ahí. */
  cancelarEnLaMaquina: boolean
  /** Dijo "sí salió aprobado" y el proveedor todavía no lo confirma. */
  todaviaNoAprobado: boolean
  /** Dijo "no salió aprobado". */
  dijoQueNo: boolean
  /** La venta ya está emitida: el cobro terminó de verdad. */
  ventaEmitida: boolean
  /** Aprobado, pero la venta tarda más de lo normal en emitirse. */
  boletaDemorada: boolean
  /** Lo que salió mal en la última acción, o por qué no se pudo mandar. */
  error: string | null
  /** Por qué falló el pedido a la máquina, guardado hasta saber si el cobro existe. */
  errorDelPedido: string | null
  maquinaNoContesta: boolean
  /**
   * La máquina no aceptó el cobro porque quedó con uno anterior sin terminar.
   * No es un rechazo: se cancela en la máquina y recién ahí se puede cobrar.
   */
  maquinaOcupada: boolean
  /** La venta tiene otro cobro vivo que no se pudo ubicar: no se ofrece nada que cobre. */
  hayCobroVivo: boolean
}

export const PANTALLA_CERRADA: EstadoDeLaPantalla = {
  fase: 'cerrada',
  intentoId: null,
  ventaId: null,
  maquinaId: null,
  maquina: '',
  monto: 0,
  documento: null,
  cobro: null,
  enviando: false,
  confirmado: false,
  ocupado: null,
  sinConexion: false,
  explicarComoCancelar: false,
  cancelarEnLaMaquina: false,
  todaviaNoAprobado: false,
  dijoQueNo: false,
  ventaEmitida: false,
  boletaDemorada: false,
  error: null,
  errorDelPedido: null,
  maquinaNoContesta: false,
  maquinaOcupada: false,
  hayCobroVivo: false,
}

export type Evento =
  | { tipo: 'empezar'; intentoId: string; ventaId: string; maquinaId: string; maquina: string; monto: number; documento: string | null }
  /** Al recargar: el cobro anotado por este equipo, con lo que diga el servidor (o nada, sin conexión). */
  | { tipo: 'retomar'; intentoId: string; ventaId: string; maquinaId: string; maquina: string; monto: number; cobro: CobroEnMaquina | null }
  /** Lo que contestó una consulta. */
  | { tipo: 'respuesta'; cobro: CobroEnMaquina }
  | { tipo: 'sin_conexion' }
  /** El pedido falló y todavía no se sabe si el cobro quedó creado: se sigue preguntando. */
  | { tipo: 'pedido_sin_confirmar'; mensaje: string | null; maquinaNoContesta: boolean }
  /** El pedido tarda demasiado en volver: se empieza a preguntar igual, porque el cobro se guarda antes de ir a la máquina. */
  | { tipo: 'pedido_demorado' }
  /** El pedido falló y el servidor confirma que el cobro no existe. */
  | { tipo: 'no_se_pudo_mandar'; mensaje: string | null; maquinaNoContesta: boolean; maquinaOcupada: boolean }
  /** El servidor no conoce el cobro que se estaba siguiendo. */
  | { tipo: 'no_existe' }
  /** 409 `YA_HAY_UN_COBRO_EN_CURSO`: se sigue ese cobro en vez de mandar otro. */
  | { tipo: 'hay_otro_cobro_vivo'; intentoId: string }
  | { tipo: 'otro_cobro_vivo_sin_ubicar'; mensaje: string | null }
  | { tipo: 'pedir_cancelar' }
  /** Lo que contestó el servidor al cancelar. */
  | { tipo: 'cancelacion'; cobro: CobroEnMaquina }
  /** No se pudo cancelar; `cobro` es cómo quedó según una consulta posterior. */
  | { tipo: 'cancelacion_fallida'; cobro: CobroEnMaquina; mensaje: string }
  | { tipo: 'no_se_pudo_cancelar'; mensaje: string }
  /** 409 `CANCELAR_EN_LA_MAQUINA`. */
  | { tipo: 'cancelar_en_la_maquina' }
  | { tipo: 'ver_como_cancelar' }
  | { tipo: 'dijo_que_si' }
  | { tipo: 'revisado'; cobro: CobroEnMaquina }
  | { tipo: 'no_se_pudo_revisar'; mensaje: string }
  | { tipo: 'dijo_que_no' }
  | { tipo: 'intentar_de_nuevo'; intentoId: string }
  | { tipo: 'volviendo' }
  | { tipo: 'venta_emitida' }
  | { tipo: 'boleta_demorada' }
  | { tipo: 'cerrar' }

/** Mientras hay un cobro que seguir: todo lo que no terminó. */
function sigueEnCurso(e: EstadoDeLaPantalla): boolean {
  return e.fase === 'mandando' || e.fase === 'en_la_maquina' || e.fase === 'sin_respuesta' || e.fase === 'aprobado'
}

/**
 * ¿La respuesta nueva es más vieja que lo que ya se sabe?
 *
 * Dos respuestas pueden cruzarse en el aire: una consulta que salió antes de
 * "revisar" y llega después. Aprobado es para siempre: el pago real manda. (Lo
 * que terminó sin plata ya no escucha respuestas: dejó de estar en curso.)
 */
function retrocede(anterior: CobroEnMaquina | null, nuevo: CobroEnMaquina): boolean {
  return anterior !== null && anterior.id === nuevo.id && anterior.estado === 'aprobado' && nuevo.estado !== 'aprobado'
}

function faseDelCobro(cobro: CobroEnMaquina, e: EstadoDeLaPantalla): Fase {
  switch (cobro.estado) {
    case 'pendiente':
      return 'mandando'
    case 'en_terminal':
      return 'en_la_maquina'
    case 'sin_respuesta':
      return 'sin_respuesta'
    // Expirado es "la caja se cansó de esperar", y el cliente pudo haber pagado
    // igual: se pregunta, salvo que la persona ya haya mirado y dicho que no.
    case 'expirado':
      return e.dijoQueNo ? 'rechazado' : 'sin_respuesta'
    case 'aprobado':
      return 'aprobado'
    case 'rechazado':
      return 'rechazado'
    case 'cancelado':
      return e.ocupado === 'cancelando' && !e.dijoQueNo ? 'cancelado_aqui' : 'rechazado'
  }
}

/** Lo que dijo el servidor de este cobro, aplicado a la pantalla. */
function aplicar(e: EstadoDeLaPantalla, cobro: CobroEnMaquina, terminaLaAccion: boolean): EstadoDeLaPantalla {
  if (!sigueEnCurso(e) || cobro.id !== e.intentoId) return e
  if (retrocede(e.cobro, cobro)) return terminaLaAccion ? { ...e, ocupado: null } : e
  const fase = faseDelCobro(cobro, e)
  const termino = fase === 'aprobado' || fase === 'rechazado' || fase === 'cancelado_aqui'
  const mismaFase = fase === e.fase
  return {
    ...e,
    fase,
    cobro,
    enviando: false,
    confirmado: true,
    sinConexion: false,
    ocupado: terminaLaAccion || termino ? null : e.ocupado,
    monto: cobro.monto > 0 ? cobro.monto : e.monto,
    maquina: cobro.terminal.nombre || e.maquina,
    maquinaId: cobro.terminal.id || e.maquinaId,
    maquinaOcupada: esMaquinaConCobroPendiente(cobro.codigo, cobro.motivo),
    documento: cobro.venta?.tipoDocumento ?? e.documento,
    ventaId: cobro.venta?.id ?? e.ventaId,
    ventaEmitida: e.ventaEmitida || (cobro.venta?.estado != null && esVentaVigente(cobro.venta.estado)),
    // Lo que se explicaba de la fase anterior no aplica en una nueva.
    explicarComoCancelar: mismaFase ? e.explicarComoCancelar : false,
    cancelarEnLaMaquina: fase === 'mandando' || fase === 'en_la_maquina' ? e.cancelarEnLaMaquina : false,
    todaviaNoAprobado: fase === 'sin_respuesta' ? e.todaviaNoAprobado : false,
    error: terminaLaAccion || !mismaFase ? null : e.error,
    boletaDemorada: fase === 'aprobado' ? e.boletaDemorada : false,
  }
}

/** Las transiciones. Un evento que no corresponde a la fase no cambia nada. */
export function cobroEnMaquina(e: EstadoDeLaPantalla, evento: Evento): EstadoDeLaPantalla {
  switch (evento.tipo) {
    case 'empezar':
      if (e.fase !== 'cerrada') return e
      return {
        ...PANTALLA_CERRADA,
        fase: 'mandando',
        intentoId: evento.intentoId,
        ventaId: evento.ventaId,
        maquinaId: evento.maquinaId,
        maquina: evento.maquina,
        monto: evento.monto,
        documento: evento.documento,
        enviando: true,
      }

    case 'retomar': {
      if (e.fase !== 'cerrada') return e
      const base: EstadoDeLaPantalla = {
        ...PANTALLA_CERRADA,
        fase: 'mandando',
        intentoId: evento.intentoId,
        ventaId: evento.ventaId,
        maquinaId: evento.maquinaId,
        maquina: evento.maquina,
        monto: evento.monto,
      }
      // Sin respuesta del servidor se retoma igual, esperando: la consulta
      // periódica dirá en qué quedó. Nunca se da por perdido.
      return evento.cobro === null ? { ...base, sinConexion: true } : aplicar(base, evento.cobro, true)
    }

    case 'respuesta':
      return aplicar(e, evento.cobro, false)

    case 'sin_conexion':
      return sigueEnCurso(e) ? { ...e, enviando: false, sinConexion: true } : e

    case 'pedido_sin_confirmar':
      if (e.fase !== 'mandando') return e
      return {
        ...e,
        enviando: false,
        sinConexion: true,
        errorDelPedido: evento.mensaje,
        maquinaNoContesta: evento.maquinaNoContesta,
      }

    case 'pedido_demorado':
      return e.fase === 'mandando' && e.enviando ? { ...e, enviando: false } : e

    case 'no_se_pudo_mandar':
      if (e.fase !== 'mandando' || e.confirmado) return e
      return {
        ...e,
        fase: 'no_se_pudo',
        enviando: false,
        ocupado: null,
        sinConexion: false,
        error: evento.mensaje,
        maquinaNoContesta: evento.maquinaNoContesta,
        maquinaOcupada: evento.maquinaOcupada,
        hayCobroVivo: false,
      }

    case 'no_existe':
      if (!sigueEnCurso(e)) return e
      return {
        ...e,
        fase: 'no_se_pudo',
        enviando: false,
        ocupado: null,
        sinConexion: false,
        // Si ya se había visto, que desaparezca es raro: antes de cobrar de nuevo, la máquina.
        error: e.confirmado
          ? 'No encontramos ese cobro en el sistema. Mira la máquina antes de cobrar de nuevo.'
          : e.errorDelPedido,
        hayCobroVivo: false,
      }

    case 'hay_otro_cobro_vivo':
      if (e.fase !== 'mandando') return e
      return { ...e, intentoId: evento.intentoId, cobro: null, enviando: false, confirmado: false, sinConexion: false }

    case 'otro_cobro_vivo_sin_ubicar':
      if (e.fase !== 'mandando') return e
      return {
        ...e,
        fase: 'no_se_pudo',
        enviando: false,
        ocupado: null,
        sinConexion: false,
        error: evento.mensaje,
        maquinaNoContesta: false,
        hayCobroVivo: true,
      }

    case 'pedir_cancelar':
      if ((e.fase !== 'mandando' && e.fase !== 'en_la_maquina') || e.ocupado !== null) return e
      return { ...e, ocupado: 'cancelando', error: null }

    case 'cancelacion':
      return e.ocupado === 'cancelando' ? aplicar(e, evento.cobro, true) : e

    case 'cancelacion_fallida': {
      if (e.ocupado !== 'cancelando') return e
      const despues = aplicar(e, evento.cobro, true)
      return despues.fase === e.fase ? { ...despues, error: evento.mensaje } : despues
    }

    case 'no_se_pudo_cancelar':
      return e.ocupado === 'cancelando' ? { ...e, ocupado: null, error: evento.mensaje } : e

    case 'cancelar_en_la_maquina':
      if (e.fase !== 'mandando' && e.fase !== 'en_la_maquina' && e.fase !== 'sin_respuesta') return e
      return {
        ...e,
        fase: 'en_la_maquina',
        ocupado: null,
        cancelarEnLaMaquina: true,
        explicarComoCancelar: true,
        todaviaNoAprobado: false,
        error: null,
      }

    case 'ver_como_cancelar':
      if (e.fase !== 'mandando' && e.fase !== 'en_la_maquina') return e
      return { ...e, explicarComoCancelar: true }

    case 'dijo_que_si':
      if (e.fase !== 'sin_respuesta' || e.ocupado !== null) return e
      return { ...e, ocupado: 'revisando', todaviaNoAprobado: false, error: null }

    case 'revisado': {
      if (e.ocupado !== 'revisando') return e
      const despues = aplicar(e, evento.cobro, true)
      return despues.fase === 'sin_respuesta' ? { ...despues, todaviaNoAprobado: true } : despues
    }

    case 'no_se_pudo_revisar':
      return e.ocupado === 'revisando' ? { ...e, ocupado: null, error: evento.mensaje } : e

    case 'dijo_que_no':
      if (e.fase !== 'sin_respuesta' || e.ocupado !== null) return e
      return { ...e, ocupado: 'cancelando', dijoQueNo: true, todaviaNoAprobado: false, error: null }

    case 'intentar_de_nuevo':
      if ((e.fase !== 'rechazado' && e.fase !== 'no_se_pudo') || e.ocupado !== null || e.ventaId === null) return e
      // Otro intento sobre el MISMO borrador, con un id nuevo: el anterior ya terminó.
      return {
        ...PANTALLA_CERRADA,
        fase: 'mandando',
        intentoId: evento.intentoId,
        ventaId: e.ventaId,
        maquinaId: e.maquinaId,
        maquina: e.maquina,
        monto: e.monto,
        documento: e.documento,
        enviando: true,
      }

    case 'volviendo':
      if (e.fase !== 'rechazado' && e.fase !== 'no_se_pudo' && e.fase !== 'cancelado_aqui') return e
      return e.ocupado === null ? { ...e, ocupado: 'volviendo' } : e

    case 'venta_emitida':
      return e.fase === 'aprobado' ? { ...e, ventaEmitida: true, boletaDemorada: false } : e

    case 'boleta_demorada':
      return e.fase === 'aprobado' && !e.ventaEmitida ? { ...e, boletaDemorada: true } : e

    case 'cerrar':
      return PANTALLA_CERRADA
  }
}

/** ¿Hay que seguir preguntándole al servidor por este cobro? */
export function hayQuePreguntar(e: EstadoDeLaPantalla): boolean {
  if (e.intentoId === null || e.enviando || e.ocupado !== null) return false
  if (e.fase === 'mandando' || e.fase === 'en_la_maquina' || e.fase === 'sin_respuesta') return true
  return e.fase === 'aprobado' && !e.ventaEmitida
}

/**
 * Dónde se cancela ahora: acá, en la máquina, o en ningún lado.
 *
 * Manda lo que diga el servidor. Si no dijo nada: "mandando" se cancela acá y
 * "en la máquina", en la máquina.
 */
export function dondeSeCancela(e: EstadoDeLaPantalla): DondeCancelar {
  if (e.fase !== 'mandando' && e.fase !== 'en_la_maquina') return null
  if (e.cancelarEnLaMaquina) return 'en_la_maquina'
  const delServidor = e.cobro?.dondeCancelar ?? null
  if (delServidor !== null) return delServidor
  return e.fase === 'mandando' ? 'aqui' : 'en_la_maquina'
}

/** Las acciones que la pantalla puede ofrecer. */
export type Accion =
  | 'cancelar'
  | 'como_cancelo'
  | 'si'
  | 'no'
  | 'intentar_de_nuevo'
  | 'otra_forma'
  | 'a_mano'
  | 'listo'
  | 'seguir_vendiendo'

export interface BotonDeCobro {
  accion: Accion
  texto: string
  /** `principal` y `secundario` son los botones grandes; `enlace`, la salida chica de abajo. */
  tipo: 'principal' | 'secundario' | 'enlace'
  /** Esta acción es la que está en curso. */
  ocupado: boolean
  deshabilitado: boolean
}

export interface VistaDeCobro {
  titulo: string
  tono: 'espera' | 'pregunta' | 'ok' | 'error'
  /** Frases cortas debajo del título. */
  frases: string[]
  /** "Débito · Visa terminada en 4242 · Autorización 123456", cuando la máquina lo informa. */
  pago: string | null
  /** El aviso de conexión, aparte y chico. */
  aviso: string | null
  botones: BotonDeCobro[]
  /** Qué hace Esc. `null`: nada, hay que contestar. */
  esc: Accion | null
}

/**
 * Cómo nombra la máquina al efectivo. Mercado Pago manda `cash`.
 *
 * NO va `money` a secas: lo que Mercado Pago llama con esa palabra es la plata
 * de la cuenta (`account_money`, el saldo de la billetera), que NO entra al
 * cajón. Decirle al cajero que reciba plata por un pago que ya se cobró a la
 * cuenta sería cobrarle dos veces al cliente, así que la duda se resuelve
 * siempre para el lado de no inventar efectivo.
 */
const ES_EFECTIVO = /^(cash|efectivo|dinero en efectivo)$/i

/**
 * CON QUÉ PAGÓ EL CLIENTE DE VERDAD, SEGÚN LA MÁQUINA.
 *
 * Esto no es un detalle de pantalla: es plata en el lugar equivocado. Una Point
 * de Mercado Pago SIEMPRE le ofrece al cliente elegir entre tarjeta y efectivo, y
 * no hay forma de impedirlo por API. En la primera venta real con una Point
 * (29-09-2026) el cliente eligió efectivo: los $2.000 quedaron en el cajón y el
 * sistema los anotó en la cuenta de tarjetas, así que el cierre de ese día mostró
 * un faltante en efectivo y un sobrante en tarjetas.
 *
 * `null` es "la máquina no lo dijo": ahí la pantalla no inventa nada y sigue
 * diciendo "Tarjeta", como hasta ahora.
 */
export function medioRealDelCobro(cobro: Pick<CobroEnMaquina, 'tarjeta'>): 'debito' | 'credito' | 'efectivo' | null {
  const tarjeta = cobro.tarjeta
  if (tarjeta === null) return null
  if (tarjeta.tipo !== null) return tarjeta.tipo
  // Sin tipo, la marca lo delata: Mercado Pago informa `cash` y ninguna tarjeta
  // se llama así. Es el caso de hoy, antes de que el backend mande el medio.
  return tarjeta.marca !== null && ES_EFECTIVO.test(tarjeta.marca.trim()) ? 'efectivo' : null
}

/** Lo que se le dice al cajero cuando el cliente pagó en efectivo en la máquina. */
export const PAGO_EN_EFECTIVO_EN_LA_MAQUINA =
  'El cliente eligió efectivo en la máquina: recibe la plata y guárdala en el cajón.'

/**
 * EL AVISO DE COBRADO NO PUEDE CALLAR QUE LA PLATA ES EFECTIVO.
 *
 * La pantalla del cobro se ve un segundo y medio y se cierra sola; el aviso
 * queda. Si el cliente pagó en efectivo, ahí es donde el cajero se entera de que
 * tiene plata que recibir.
 */
export function avisoConElMedioReal(aviso: string, cobro: Pick<CobroEnMaquina, 'tarjeta'>): string {
  return medioRealDelCobro(cobro) === 'efectivo'
    ? `${aviso} · Pagado en efectivo en la máquina: la plata va al cajón`
    : aviso
}

/**
 * EL PAPEL Y LA PANTALLA DICEN CON QUÉ TARJETA SE PAGÓ (M1-RF9).
 *
 * "Débito · Visa terminada en 4242 · Autorización 123456". Lo que el proveedor
 * no entregó simplemente no va: sin nada, dice "Tarjeta". Y si no fue con
 * tarjeta, dice "Efectivo": no hay marca ni últimos cuatro que mostrar.
 */
export function textoDelPago(cobro: Pick<CobroEnMaquina, 'tarjeta' | 'autorizacion'>): string {
  const tarjeta = cobro.tarjeta
  const real = medioRealDelCobro(cobro)
  if (real === 'efectivo') {
    return cobro.autorizacion ? `Efectivo · Autorización ${cobro.autorizacion}` : 'Efectivo'
  }
  const medio = real === 'debito' ? 'Débito' : real === 'credito' ? 'Crédito' : 'Tarjeta'
  const marca = tarjeta?.marca?.trim() ? conMayuscula(tarjeta.marca.trim()) : null
  const ultimos = tarjeta?.ultimos4 ? tarjeta.ultimos4.replace(/\D/g, '').slice(-4) : ''
  const cual =
    marca !== null && ultimos !== ''
      ? `${marca} terminada en ${ultimos}`
      : marca !== null
        ? marca
        : ultimos !== ''
          ? `terminada en ${ultimos}`
          : null
  const autorizacion = cobro.autorizacion ? `Autorización ${cobro.autorizacion}` : null
  return [medio, cual, autorizacion].filter((parte) => parte !== null).join(' · ')
}

/** "visa" se lee "Visa"; lo que ya trae mayúsculas se respeta ("VISA", "MasterCard"). */
function conMayuscula(texto: string): string {
  return texto === texto.toLowerCase() ? texto.charAt(0).toUpperCase() + texto.slice(1) : texto
}

/**
 * ¿El código del error dice que la máquina no contesta? El contrato no fija uno,
 * así que se reconoce por las palabras con que el backend nombra sus códigos.
 */
export function esMaquinaQueNoContesta(codigo: string | null): boolean {
  return codigo !== null && /NO_CONTESTA|NO_RESPONDE|DESCONECTAD|APAGAD|SIN_SENAL|OFFLINE|TIMEOUT/.test(codigo)
}

/** Los nombres con que el backend puede llamar a "la máquina quedó ocupada". */
const CODIGO_DE_MAQUINA_OCUPADA = /COBRO_PENDIENTE|COBRO_ENCOLADO|ORDEN_PENDIENTE|ORDEN_ENCOLADA|MAQUINA_OCUPADA|ALREADY_QUEUED/
/**
 * Y las palabras con que lo cuenta mientras no manda código. El servidor no
 * repite el error crudo de Mercado Pago: manda su propia frase, y ya la escribió
 * de dos maneras distintas ("la máquina YA tiene un cobro pendiente. Cancélalo
 * en la máquina..." y "la máquina tiene un cobro pendiente EN SU PANTALLA.
 * Cancélalo ahí..."). Por eso se busca lo único que las dos dicen, sin el "ya"
 * ni el final: si se pide la frase completa, la pantalla vuelve a decir
 * "Rechazado" el día que el servidor le cambie una palabra.
 */
const MOTIVO_DE_MAQUINA_OCUPADA = /tiene un cobro pendiente|cobro pendiente en (la m[áa]quina|su pantalla)|already_queued/i

/**
 * LA MÁQUINA QUEDÓ CON UN COBRO ANTERIOR SIN TERMINAR: NO ES UN RECHAZO.
 *
 * Pasó toda una noche de pruebas con una Point real (29 y 30-09-2026): la orden
 * anterior sigue encolada en el aparato y Mercado Pago rebota todo cobro nuevo
 * con 409 `already_queued_order_for_terminal`. Nadie pasó una tarjeta, así que
 * decir "Rechazado" manda al cajero a buscar por el lado equivocado.
 *
 * Se reconoce por el código, que es el contrato
 * (`CODIGOS_DEL_COBRO.maquinaConCobroPendiente`), y si todavía no llega, por las
 * palabras del motivo, igual que `esMaquinaQueNoContesta`. Así la pantalla dice
 * la verdad con el backend de hoy y sigue diciéndola con el de mañana.
 */
export function esMaquinaConCobroPendiente(codigo: string | null, motivo: string | null): boolean {
  if (codigo !== null && CODIGO_DE_MAQUINA_OCUPADA.test(codigo)) return true
  return motivo !== null && MOTIVO_DE_MAQUINA_OCUPADA.test(motivo)
}

function comoSeCancela(e: EstadoDeLaPantalla): string[] {
  if (e.cancelarEnLaMaquina) {
    return ['Ya llegó a la máquina, así que se cancela ahí: aprieta Cancelar o la tecla roja.', 'Esta pantalla se actualiza sola.']
  }
  if (e.explicarComoCancelar) {
    return ['Se cancela en la máquina: aprieta Cancelar o la tecla roja.', 'Esta pantalla se actualiza sola.']
  }
  return []
}

function emitiendo(documento: string | null): string {
  if (documento === 'factura') return 'Emitiendo la factura'
  if (documento === 'ticket') return 'Registrando el comprobante interno'
  if (documento === 'boleta') return 'Emitiendo la boleta'
  return 'Emitiendo la venta'
}

function boton(
  accion: Accion,
  texto: string,
  tipo: BotonDeCobro['tipo'],
  e: EstadoDeLaPantalla,
  enCurso: Ocupado = null,
): BotonDeCobro {
  return { accion, texto, tipo, ocupado: enCurso !== null && e.ocupado === enCurso, deshabilitado: e.ocupado !== null }
}

const SIN_CONEXION = 'Sin conexión con el sistema: seguimos intentando.'

/**
 * LA MÁQUINA NO ACEPTÓ EL COBRO PORQUE TIENE UNO PENDIENTE.
 *
 * Lo primero que dice es que nadie rechazó la tarjeta, porque es exactamente lo
 * que el cajero cree cuando ve "Rechazado", y lo segundo es lo único que
 * destraba la máquina: cancelar ahí. Se ofrece intentar de nuevo (después de
 * cancelar, el mismo cobro sale), cobrar de otra forma, y la máquina a mano.
 */
function vistaDeMaquinaOcupada(e: EstadoDeLaPantalla): VistaDeCobro {
  return {
    titulo: 'La máquina todavía tiene un cobro pendiente',
    tono: 'error',
    frases:
      e.ocupado === 'volviendo'
        ? ['Volviendo a la cuenta']
        : [
            'Nadie rechazó la tarjeta: la máquina quedó con un cobro anterior esperando.',
            'Cancélalo en la máquina (aprieta Cancelar o la tecla roja) y vuelve a intentar.',
          ],
    pago: null,
    aviso: null,
    botones: [
      boton('intentar_de_nuevo', 'Intentar de nuevo', 'principal', e),
      boton('otra_forma', 'Cobrar de otra forma', 'secundario', e, 'volviendo'),
      boton('a_mano', 'Cobrar con la máquina a mano', 'enlace', e),
    ],
    esc: e.ocupado === null ? 'otra_forma' : null,
  }
}

/** LO QUE VE EL CAJERO en cada momento del cobro. */
export function loQueSeVe(e: EstadoDeLaPantalla): VistaDeCobro {
  const aviso = e.sinConexion ? SIN_CONEXION : null
  const conError = (frases: string[]) => (e.error ? [...frases, e.error] : frases)

  switch (e.fase) {
    case 'cerrada':
      return { titulo: '', tono: 'espera', frases: [], pago: null, aviso: null, botones: [], esc: null }

    case 'mandando':
    case 'en_la_maquina': {
      const donde = dondeSeCancela(e)
      const botones: BotonDeCobro[] = []
      if (donde === 'aqui') {
        botones.push(boton('cancelar', e.ocupado === 'cancelando' ? 'Cancelando' : 'Cancelar', 'secundario', e, 'cancelando'))
      } else if (donde === 'en_la_maquina' && !e.explicarComoCancelar) {
        botones.push(boton('como_cancelo', '¿Cómo lo cancelo?', 'secundario', e))
      }
      return {
        titulo: e.fase === 'mandando' ? 'Mandando a la máquina' : 'El cliente está pagando en la máquina',
        tono: 'espera',
        frases: conError(comoSeCancela(e)),
        pago: null,
        aviso,
        botones,
        esc: donde === 'aqui' ? (e.ocupado === null ? 'cancelar' : null) : donde === 'en_la_maquina' ? 'como_cancelo' : null,
      }
    }

    case 'sin_respuesta': {
      const frases =
        e.ocupado === 'revisando'
          ? ['Revisando con la máquina']
          : e.todaviaNoAprobado
            ? ['Todavía no lo vemos aprobado: espera unos segundos.']
            : ['La máquina no nos contestó a tiempo.']
      return {
        titulo: 'Mira la pantalla de la máquina: ¿salió aprobado?',
        tono: 'pregunta',
        frases: conError(frases),
        pago: null,
        aviso,
        botones: [
          boton('si', e.ocupado === 'revisando' ? 'Revisando' : 'Sí', 'principal', e, 'revisando'),
          boton('no', e.ocupado === 'cancelando' ? 'Cancelando' : 'No', 'secundario', e, 'cancelando'),
        ],
        // Hay que contestar: un Esc sin querer no puede decidir por la persona.
        esc: null,
      }
    }

    case 'aprobado': {
      const pago = e.cobro && (e.cobro.tarjeta !== null || e.cobro.autorizacion !== null) ? textoDelPago(e.cobro) : null
      // LO PRIMERO, si el cliente eligió efectivo en la máquina: hay plata que
      // recibir, y el cajero solo se entera por acá.
      const enEfectivo =
        e.cobro !== null && medioRealDelCobro(e.cobro) === 'efectivo' ? [PAGO_EN_EFECTIVO_EN_LA_MAQUINA] : []
      if (e.ventaEmitida) {
        return {
          titulo: 'Aprobado',
          tono: 'ok',
          frases: [...enEfectivo, e.documento ? avisoDeEmision(e.documento) : 'Venta emitida'],
          pago,
          aviso: null,
          botones: [boton('listo', 'Listo', 'principal', e)],
          esc: 'listo',
        }
      }
      if (e.boletaDemorada) {
        return {
          titulo: 'Aprobado',
          tono: 'ok',
          frases: [
            ...enEfectivo,
            'El pago entró, pero el documento todavía no sale.',
            'No vuelvas a cobrar: la venta queda avisada para revisarla.',
          ],
          pago,
          aviso,
          botones: [boton('seguir_vendiendo', 'Seguir vendiendo', 'principal', e)],
          esc: 'seguir_vendiendo',
        }
      }
      return {
        titulo: 'Aprobado',
        tono: 'ok',
        frases: [...enEfectivo, emitiendo(e.documento)],
        pago,
        aviso,
        botones: [],
        esc: null,
      }
    }

    case 'rechazado': {
      if (e.maquinaOcupada) return vistaDeMaquinaOcupada(e)
      const estado = e.cobro?.estado
      const titulo =
        estado === 'cancelado'
          ? e.dijoQueNo
            ? 'No se cobró'
            : 'Se canceló en la máquina'
          : estado === 'expirado'
            ? 'No se cobró'
            : 'Rechazado'
      // El motivo tal como lo manda el servidor, que ya lo traduce.
      const motivo = e.cobro?.motivo ?? (estado === 'rechazado' || estado === undefined ? 'La máquina no aprobó el pago.' : null)
      return {
        titulo,
        tono: 'error',
        frases: e.ocupado === 'volviendo' ? ['Volviendo a la cuenta'] : motivo !== null ? [motivo] : [],
        pago: null,
        aviso: null,
        botones: [
          boton('intentar_de_nuevo', 'Intentar de nuevo', 'principal', e),
          boton('otra_forma', 'Cobrar de otra forma', 'secundario', e, 'volviendo'),
          boton('a_mano', 'Cobrar con la máquina a mano', 'enlace', e),
        ],
        esc: e.ocupado === null ? 'otra_forma' : null,
      }
    }

    case 'no_se_pudo': {
      if (e.maquinaOcupada) return vistaDeMaquinaOcupada(e)
      if (e.hayCobroVivo) {
        return {
          titulo: 'Esta venta ya tiene un cobro en curso',
          tono: 'error',
          frases: [...(e.error ? [e.error] : []), 'Espera a que termine antes de volver a cobrar.'],
          pago: null,
          aviso: null,
          botones: [boton('intentar_de_nuevo', 'Intentar de nuevo', 'principal', e)],
          esc: null,
        }
      }
      return {
        titulo: e.maquinaNoContesta ? 'La máquina no contesta' : 'No pudimos mandar el cobro a la máquina',
        tono: 'error',
        frases: e.ocupado === 'volviendo' ? ['Volviendo a la cuenta'] : e.error ? [e.error] : [],
        pago: null,
        aviso: null,
        botones: [
          boton('a_mano', 'Cobrar con la máquina a mano', 'principal', e),
          boton('intentar_de_nuevo', 'Intentar de nuevo', 'secundario', e),
          boton('otra_forma', 'Cobrar de otra forma', 'enlace', e, 'volviendo'),
        ],
        esc: e.ocupado === null ? 'otra_forma' : null,
      }
    }

    case 'cancelado_aqui':
      return {
        titulo: 'Cobro cancelado',
        tono: 'espera',
        frases: ['Volviendo a la cuenta'],
        pago: null,
        aviso: null,
        botones: [],
        esc: null,
      }
  }
}

/** ¿La pantalla ofrece esta acción ahora? Lo que no se ofrece no se hace, aunque llegue por teclado. */
export function seOfrece(e: EstadoDeLaPantalla, accion: Accion): boolean {
  const vista = loQueSeVe(e)
  return vista.esc === accion || vista.botones.some((b) => b.accion === accion && !b.deshabilitado)
}

/**
 * El id del cobro: un uuid v4, que es la clave de idempotencia (§13.3).
 *
 * `randomUUID` existe solo en https o localhost; una tablet que entra por la IP
 * del local no lo tiene, y un id que no es uuid lo rechazaría el servidor. Por
 * eso se arma también con `getRandomValues`, que está en todo navegador.
 */
export function nuevoIdDeCobro(cripto: Pick<Crypto, 'getRandomValues'> & { randomUUID?: () => string } | undefined = globalThis.crypto): string {
  if (typeof cripto?.randomUUID === 'function') return cripto.randomUUID()
  const bytes = new Uint8Array(16)
  if (typeof cripto?.getRandomValues === 'function') cripto.getRandomValues(bytes)
  else for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256)
  bytes[6] = (bytes[6] & 0x0f) | 0x40
  bytes[8] = (bytes[8] & 0x3f) | 0x80
  const h = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`
}
