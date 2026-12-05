import type { AvisoDelPlan, MiPlan } from '../api/plan'
import { NEGOCIO_EN_PAUSA, NEGOCIO_SUSPENDIDO, type CodigoDeBloqueo } from '../api/bloqueo-del-plan'
import type { AccionDelAviso } from './toast'
import { enlaceDeSoporte } from './soporte'
import { fecha, fechaLocal } from './format'

/**
 * EL AVISO DE ARRIBA DE TODAS LAS PANTALLAS (PRD del onboarding, O2-RF9).
 *
 * Qué se le dice al negocio sobre su plan, con qué color y qué botón. Vive
 * acá, sin nada de pantalla, para que cada caso quede fijado en un test: es un
 * aviso que puede dejar a alguien sin vender, y el único cliente real (don
 * Claudio, activo y sin fecha de pago) no puede ver ninguno.
 *
 * Quien decide QUÉ aviso toca es el backend (`aviso` de mi-plan). Acá se
 * decide cómo se dice. La única excepción es un 402 recién llegado: si el
 * backend acaba de rechazar algo por el plan, eso manda aunque el plan leído
 * sea de antes.
 */

/** A dónde llevan los botones del aviso: Configuración, pestaña Plan. */
export const RUTA_DE_LOS_PLANES = '/configuracion?pestana=plan'

/** Lo que se le dice al que no es administrador en vez del botón. */
export const PIDELE_AL_DUENO = 'Pídele al dueño que active el plan.'

export interface AccionDeCuenta {
  texto: string
  /** Una ruta de la aplicación, o un `mailto:` cuando `correo` es verdadero. */
  a: string
  correo: boolean
}

export interface AvisoDeCuenta {
  tipo: AvisoDelPlan
  /** Ámbar: todavía se puede salvar. Rojo: ya no vende, o está a días de no vender. */
  tono: 'ambar' | 'rojo'
  texto: string
  /** El botón. Solo para el administrador, que es quien puede activar el plan. */
  accion: AccionDeCuenta | null
  /** Para el que no es administrador, en lugar del botón. */
  paraElQueNoEsAdmin: string | null
  /** Solo el ámbar se cierra, y por el día. */
  cerrable: boolean
  /** Identifica ESTE aviso: cerrar uno no esconde el siguiente. */
  clave: string
}

export interface ContextoDelAviso {
  esAdmin: boolean
  /** Un 402 que llegó después de la última lectura del plan. */
  bloqueo?: CodigoDeBloqueo | null
  ahora?: Date
  /** Para armar el correo del negocio suspendido. */
  negocio?: string
  subdominio?: string
}

/**
 * QUÉ AVISO TOCA. Lo del backend, salvo que el negocio ya no pueda operar: ahí
 * manda eso, aunque el `aviso` diga otra cosa, porque lo que la persona
 * necesita saber es que no puede vender.
 */
export function tipoDeAviso(plan: MiPlan | null, bloqueo: CodigoDeBloqueo | null = null): AvisoDelPlan | null {
  if (bloqueo === NEGOCIO_SUSPENDIDO || plan?.estado === 'suspendido' || plan?.aviso === 'suspendido') {
    return 'suspendido'
  }
  // La pausa deja vender: no es "modo consulta". Si el plan ya dice otra cosa
  // (pagó, o pasó a modo consulta), manda el plan.
  if (bloqueo !== null && bloqueo !== NEGOCIO_EN_PAUSA) return 'vencido'
  if (plan === null) return bloqueo === NEGOCIO_EN_PAUSA ? 'en_pausa' : null
  if (!plan.puedeOperar || plan.estado === 'solo_lectura' || plan.aviso === 'vencido') return 'vencido'
  if (bloqueo === NEGOCIO_EN_PAUSA && plan.aviso !== null) return 'en_pausa'
  return plan.aviso
}

const DIA_MS = 24 * 60 * 60 * 1000

/** Días enteros que faltan hasta esa fecha, redondeando hacia arriba (nunca negativo). */
function diasHastaDesde(iso: string, ahora: Date): number {
  return Math.max(0, Math.ceil((fechaLocal(iso).getTime() - ahora.getTime()) / DIA_MS))
}

function textoPorVencer(n: number | null, fin: string | null, pagado: boolean): string {
  const de = pagado ? 'de plan pagado' : 'de prueba'
  const activa = pagado ? 'Renueva tu plan' : 'Activa tu plan'
  if (n === null || fin === null) {
    return pagado
      ? 'Tu plan pagado está por vencer. Renuévalo para seguir vendiendo.'
      : 'Tu prueba está por terminar. Activa tu plan para seguir vendiendo.'
  }
  if (n <= 0) {
    return pagado
      ? 'Hoy vence tu plan. Renuévalo para seguir vendiendo mañana.'
      : 'Hoy termina tu prueba. Activa tu plan para seguir vendiendo mañana.'
  }
  const cuantos = n === 1 ? `Te queda 1 día ${de}` : `Te quedan ${n} días ${de}`
  return `${cuantos}. ${activa} para seguir vendiendo después del ${fecha(fin)}.`
}

function textoEnGracia(fin: string | null, hasta: string | null, pagado: boolean, pausa: string | null = null): string {
  const termino = pagado
    ? `Tu plan venció${fin ? ` el ${fecha(fin)}` : ''}.`
    : `Tu prueba terminó${fin ? ` el ${fecha(fin)}` : ''}.`
  const plazo = hasta ? `Tienes hasta el ${fecha(hasta)}` : 'Tienes pocos días'
  const para = pagado ? 'para renovarlo' : 'para activar tu plan'
  // Lo pagado tiene 30 días y desde el 15 solo se vende (02-11-2026): se avisa antes.
  if (pagado && pausa !== null) {
    return `${termino} ${plazo} ${para}. Desde el ${fecha(pausa)} solo vas a poder vender, emitir y cobrar.`
  }
  return `${termino} ${plazo} ${para}; después vas a poder mirar, pero no vender.`
}

/** Pagó, no renovó y lleva 15 días o más: sigue vendiendo, lo demás espera. */
function textoEnPausa(hasta: string | null): string {
  const boletas = hasta ? ` Tus boletas siguen saliendo hasta el ${fecha(hasta)}.` : ''
  return `Tu plan está pendiente de pago: puedes vender, emitir y cobrar, pero lo demás espera a que lo renueves.${boletas}`
}

export function avisoDeCuenta(plan: MiPlan | null, contexto: ContextoDelAviso): AvisoDeCuenta | null {
  const tipo = tipoDeAviso(plan, contexto.bloqueo ?? null)
  if (tipo === null) return null
  const ahora = contexto.ahora ?? new Date()
  const alPlan = (texto: string): AccionDeCuenta => ({ texto, a: RUTA_DE_LOS_PLANES, correo: false })
  /** El botón para el administrador; para el resto, la frase. */
  const segunQuien = (accion: AccionDeCuenta, paraElResto: string) =>
    contexto.esAdmin
      ? { accion, paraElQueNoEsAdmin: null }
      : { accion: null, paraElQueNoEsAdmin: paraElResto }
  const pagado = plan?.estado === 'activo'

  switch (tipo) {
    case 'por_vencer': {
      const fin = (pagado ? plan?.pagadoHasta : plan?.pruebaHasta) ?? null
      const n = plan?.diasRestantes ?? (fin ? diasHastaDesde(fin, ahora) : null)
      return {
        tipo,
        tono: 'ambar',
        texto: textoPorVencer(n, fin, pagado),
        ...segunQuien(alPlan('Ver mi plan'), PIDELE_AL_DUENO),
        cerrable: true,
        clave: `por_vencer:${fin ?? ''}`,
      }
    }
    case 'en_gracia': {
      const fin = (pagado ? plan?.pagadoHasta : plan?.pruebaHasta) ?? null
      const hasta = plan?.graciaHasta ?? null
      return {
        tipo,
        tono: 'rojo',
        texto: textoEnGracia(fin, hasta, pagado, plan?.pausaDesde ?? null),
        ...segunQuien(alPlan(pagado ? 'Renovar plan' : 'Activar plan'), PIDELE_AL_DUENO),
        cerrable: false,
        clave: `en_gracia:${hasta ?? ''}`,
      }
    }
    case 'en_pausa': {
      const hasta = plan?.graciaHasta ?? null
      return {
        tipo,
        tono: 'rojo',
        texto: textoEnPausa(hasta),
        ...segunQuien(alPlan('Renovar plan'), PIDELE_AL_DUENO),
        cerrable: false,
        clave: `en_pausa:${hasta ?? ''}`,
      }
    }
    case 'vencido':
      return {
        tipo,
        tono: 'rojo',
        texto:
          'Tu negocio quedó en modo consulta: puedes mirar y bajar todo, pero para vender tienes que activar un plan.',
        ...segunQuien(alPlan('Activar plan'), PIDELE_AL_DUENO),
        cerrable: false,
        clave: 'vencido',
      }
    case 'suspendido':
      return {
        tipo,
        tono: 'rojo',
        texto: 'Tu negocio está suspendido: puedes mirar y bajar todo, pero no vender.',
        ...segunQuien(
          {
            texto: 'Escríbenos',
            a: enlaceDeSoporte({
              negocio: contexto.negocio,
              subdominio: contexto.subdominio,
              pantalla: 'Aviso de negocio suspendido',
            }),
            correo: true,
          },
          'Pídele al dueño que nos escriba.',
        ),
        cerrable: false,
        clave: 'suspendido',
      }
    case 'cobro_fallido': {
      // El backend manda `cobro_fallido` antes que `en_gracia`: puede llegar con
      // la fecha ya pasada. Ahí ya no es "atención", es que en días deja de vender.
      const enPrueba = plan?.estado === 'trial'
      const fin = (enPrueba ? plan?.pruebaHasta : plan?.pagadoHasta) ?? null
      const yaVencio = fin !== null && fechaLocal(fin).getTime() <= ahora.getTime()
      const hasta = plan?.graciaHasta ?? null
      const tarjeta = contexto.esAdmin ? 'tu tarjeta' : 'la tarjeta con que se paga el plan'
      const sigue = enPrueba ? 'La prueba sigue' : 'El plan sigue activo'
      const texto = yaVencio
        ? `No pudimos cobrar ${tarjeta}. ${hasta ? `Hay tiempo hasta el ${fecha(hasta)}` : 'Quedan pocos días'} para actualizarla; después vas a poder mirar, pero no vender.`
        : `No pudimos cobrar ${tarjeta}.${fin ? ` ${sigue} hasta el ${fecha(fin)}.` : ''}`
      return {
        tipo,
        tono: yaVencio ? 'rojo' : 'ambar',
        texto,
        ...segunQuien(alPlan('Actualizar tarjeta'), 'Pídele al dueño que la actualice.'),
        cerrable: !yaVencio,
        clave: `cobro_fallido:${fin ?? ''}:${yaVencio ? 'vencido' : 'vigente'}`,
      }
    }
  }
}

/**
 * EL BOTÓN DEL AVISO QUE SALE CUANDO ALGO SE RECHAZA POR EL PLAN (O2-RF11).
 *
 * Solo para el administrador: al resto no le sirve ir a una pestaña donde no
 * puede hacer nada, y para eso está el aviso de arriba con "Pídele al dueño".
 */
export function accionDelBloqueo(codigo: CodigoDeBloqueo, esAdmin: boolean): AccionDelAviso | undefined {
  if (!esAdmin) return undefined
  return {
    texto: codigo === NEGOCIO_SUSPENDIDO ? 'Ver mi plan' : codigo === NEGOCIO_EN_PAUSA ? 'Renovar plan' : 'Activar plan',
    a: RUTA_DE_LOS_PLANES,
  }
}

/** Lo que se guarda al cerrar un aviso: cuál y qué día. Mañana vuelve. */
export function marcaDeCierre(clave: string, hoy: string): string {
  return `${clave}@${hoy}`
}

/** ¿Este aviso lo cerraron hoy? Un aviso que no se cierra, nunca está cerrado. */
export function cerradoHoy(aviso: AvisoDeCuenta, guardado: string | null, hoy: string, prefijo = ''): boolean {
  return aviso.cerrable && guardado === marcaDeCierre(`${prefijo}${aviso.clave}`, hoy)
}
