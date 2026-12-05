import { detalleDelError } from '../api/error-con-detalle'
import type { Cuenta, DestinoPorMedio } from '../api/caja'
import { cajaPreferida } from '../api/caja'
import { CODIGO_CAJA_CERRADA_AL_VENDER } from './turno-al-cobrar'

/**
 * TOMAR, ABONAR O ENTREGAR UN ENCARGO CON LA CAJA CERRADA SE PREGUNTA, COMO EN
 * VENDER (hallazgo H6 de la revisión del 03-12-2026).
 *
 * Con el turno cerrado, el retiro respondía 200 y el dinero entraba fuera de
 * todo cuadre. El servidor ahora contesta 409 `CAJA_CERRADA_AL_VENDER` al tomar
 * con seña, al abonar y al entregar cobrando, igual que Vender. Sin esta
 * pregunta la pantalla quedaba trabada en ese 409: no había cómo cobrar igual.
 *
 * Las salidas son las de Vender (`CajaCerradaAlCobrar`): abrir la caja ahí
 * mismo y cobrar, o cobrar sin abrirla, que reenvía el mismo pedido con
 * `conCajaCerrada: true`. El servidor decide cuándo preguntar (el local que
 * nunca abrió turno, o lo que no mete dinero, pasa como siempre): la pantalla
 * no pregunta antes, contesta a ese 409.
 */

/** ¿El servidor frenó el cobro porque la caja del local está cerrada? */
export function esLaCajaCerrada(error: unknown): boolean {
  return detalleDelError(error).codigo === CODIGO_CAJA_CERRADA_AL_VENDER
}

/**
 * El mismo cuerpo, y si quien cobra ya dijo que cobra sin abrir la caja, con
 * `conCajaCerrada: true`. Sin esa confirmación el cuerpo queda como estaba: un
 * servidor anterior no conoce el campo.
 */
export function conLaCajaCerrada<T extends object>(cuerpo: T, cobraSinAbrir: boolean): T & { conCajaCerrada?: true } {
  return cobraSinAbrir ? { ...cuerpo, conCajaCerrada: true } : cuerpo
}

/**
 * La caja que se ofrece abrir: la del efectivo según la configuración de
 * cuentas por medio, y si no hay, la preferida. Es la misma que elige Vender.
 */
export function cajaParaAbrir(cuentas: readonly Cuenta[], destinos: readonly DestinoPorMedio[]): Cuenta | null {
  const activas = cuentas.filter((c) => c.activa)
  const configurada = destinos.find((d) => d.medio === 'efectivo')
  if (configurada) return activas.find((c) => c.id === configurada.cuentaId) ?? cajaPreferida(activas) ?? null
  return cajaPreferida(activas) ?? activas[0] ?? null
}
