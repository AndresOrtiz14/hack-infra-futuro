import type { CobroEnElAgente, MarcaPorElAgente } from './agente-local'
import { esMarcaPorElAgente } from './agente-local'
import type { CobroEnMaquina, MaquinaDeCobro } from '../api/cobro-integrado'

/**
 * EL COBRO CON GETNET O TRANSBANK EN LA CAJA (29-10-2026, traído del restaurant).
 *
 * El servidor no le habla a esas máquinas: se las habla el agente del
 * computador de la caja. Así que la caja hace de puente:
 *
 * 1. le pide el cobro al servidor, como con cualquier máquina (queda guardado
 *    antes de ir a la máquina, y el servidor lo deja "sin respuesta" porque no
 *    tiene cómo saber cómo va);
 * 2. le pide al agente que se lo mande a la máquina, con el mismo id;
 * 3. le pregunta al agente cómo va y, cuando termina, le lleva al servidor la
 *    constancia que firmó el agente. El servidor la cree solo si la firma es
 *    del agente de este local: la caja no puede inventar un aprobado.
 *
 * Lo que decide vive acá, sin pantalla, para probarlo. El hook hace las llamadas.
 */

/** Dónde le habla el agente a la máquina, o null si esta máquina no cobra por el agente. */
export function porElAgente(maquina: Pick<MaquinaDeCobro, 'proveedor' | 'serial'> | null | undefined): { marca: MarcaPorElAgente; direccion: string } | null {
  if (!maquina || !esMarcaPorElAgente(maquina.proveedor) || maquina.serial.trim() === '') return null
  return { marca: maquina.proveedor, direccion: maquina.serial.trim() }
}

/**
 * Lo que se le muestra a la caja. El servidor dice "sin respuesta" (no sabe),
 * que en la pantalla es "la máquina no contesta"; si el agente dice que la
 * máquina lo tiene, es que está en la máquina. Getnet se puede cancelar desde
 * acá antes de la clave; Transbank solo en la máquina. Si el agente no lo
 * tiene o no sabe cómo terminó, se muestra lo del servidor: mirar la máquina,
 * que es la regla.
 */
export function paraMostrar(cobro: CobroEnMaquina, enLaMaquina: CobroEnElAgente | null, marca: MarcaPorElAgente): CobroEnMaquina {
  const vivo = cobro.estado === 'pendiente' || cobro.estado === 'en_terminal' || cobro.estado === 'sin_respuesta' || cobro.estado === 'expirado'
  if (enLaMaquina?.idCobro !== cobro.id || enLaMaquina.estado !== 'en_maquina' || !vivo) return cobro
  return { ...cobro, estado: 'en_terminal', dondeCancelar: marca === 'transbank' ? 'en_la_maquina' : 'aqui' }
}

/** El agente terminó el cobro y lo firmó: la constancia ya se puede llevar al servidor. La dudosa no. */
export function constanciaParaLlevar(enLaMaquina: CobroEnElAgente | null): { firmado: string; firma: string } | null {
  if (!enLaMaquina || enLaMaquina.estado === 'en_maquina' || enLaMaquina.estado === 'dudoso') return null
  if (!enLaMaquina.firmado || !enLaMaquina.firma) return null
  return { firmado: enLaMaquina.firmado, firma: enLaMaquina.firma }
}

export interface PuenteConElAgente {
  /** Cómo va en el agente; `null` si no lo tiene (nunca le llegó). */
  leer: (id: string) => Promise<CobroEnElAgente | null>
  /** Le lleva al servidor la constancia firmada; devuelve el cobro al día. */
  llevar: (id: string, constancia: { firmado: string; firma: string }) => Promise<CobroEnMaquina | null>
  /** El cobro en el servidor. */
  consultar: (id: string) => Promise<CobroEnMaquina | null>
}

/**
 * Una vuelta de la consulta: se le pregunta al agente y, si terminó, la
 * constancia va al servidor; si no, se pregunta al servidor y se muestra con
 * lo que dice el agente. Si el agente no contesta, vale lo del servidor.
 */
export async function consultarPorElAgente(id: string, marca: MarcaPorElAgente, puente: PuenteConElAgente): Promise<CobroEnMaquina | null> {
  let enLaMaquina: CobroEnElAgente | null = null
  try {
    enLaMaquina = await puente.leer(id)
  } catch {
    // El agente no contesta: se sigue con lo que sabe el servidor.
  }
  const constancia = constanciaParaLlevar(enLaMaquina)
  if (constancia) {
    const alDia = await puente.llevar(id, constancia)
    if (alDia !== null) return alDia
  }
  const cobro = await puente.consultar(id)
  return cobro === null ? null : paraMostrar(cobro, enLaMaquina, marca)
}

/** Lo que contestó el agente al pedirle que la máquina suelte el cobro. `null`: no contestó. */
export type LoQueDijoElAgenteAlCancelar = { pudo: boolean; mensaje: string | null; loTiene: boolean } | null

export type ComoSeCancela =
  /** Ya no hay plata en juego: se cancela en el servidor. */
  | { hacer: 'en_el_servidor' }
  /** Transbank: se cancela en la máquina. */
  | { hacer: 'en_la_maquina' }
  /** No se cancela en ningún lado: se le dice a la persona qué mirar. */
  | { hacer: 'avisar'; mensaje: string }

export const EL_AGENTE_NO_CONTESTA_AL_CANCELAR =
  'El computador de la caja no contesta, así que no sabemos si la máquina tiene el cobro. Mira la máquina: si sigue esperando la tarjeta, cancélalo ahí.'

/**
 * CANCELAR UN COBRO DE GETNET O TRANSBANK (Pagos #3, 28-11-2026).
 *
 * El servidor no ve la máquina: solo el agente sabe si la tiene. Antes, si el
 * agente no contestaba, la pantalla cancelaba igual en el servidor; si el
 * cliente alcanzaba a pagar, la constancia de ese pago ya no la llevaba nadie y
 * la plata quedaba descontada sin venta ni cobro.
 *
 * Se cancela en el servidor solo si ya no hay plata en juego: el agente soltó
 * el cobro, nunca lo tuvo, o la persona miró la máquina y dijo que no se pagó.
 */
export function comoCancelarPorElAgente(
  marca: MarcaPorElAgente,
  dijo: LoQueDijoElAgenteAlCancelar,
  laPersonaMiroLaMaquina: boolean,
): ComoSeCancela {
  if (dijo === null) {
    return laPersonaMiroLaMaquina ? { hacer: 'en_el_servidor' } : { hacer: 'avisar', mensaje: EL_AGENTE_NO_CONTESTA_AL_CANCELAR }
  }
  if (dijo.pudo || !dijo.loTiene) return { hacer: 'en_el_servidor' }
  if (marca === 'transbank') return { hacer: 'en_la_maquina' }
  return { hacer: 'avisar', mensaje: dijo.mensaje ?? 'La máquina ya no deja cancelar: el cliente está pagando.' }
}
