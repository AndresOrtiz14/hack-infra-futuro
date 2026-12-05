import { montoSugeridoAlAbrir } from './caja-simple'

/**
 * ABRIR LA CAJA COMPLETA CON LA PLATA DE VERDAD.
 *
 * Dos errores que le cobraban el faltante dos veces al cajero:
 * - Tras un cierre con faltante se proponía el saldo que el sistema creía
 *   tener y no lo que se contó. Confirmar sin mirar abría el turno con plata
 *   que no estaba, y el próximo cierre volvía a salir corto por lo mismo.
 * - El ajuste al abrir usaba una clave por DÍA: la segunda apertura del mismo
 *   día chocaba con la de la mañana, el servidor la tomaba por repetida y el
 *   turno abría con el monto de antes y no con lo contado.
 */

/** El último cierre de verdad de la lista (los reemplazados y el turno abierto no cuentan). */
export function ultimoCierreCerrado<T extends { estado: string }>(cierres: readonly T[]): T | null {
  return cierres.find((c) => c.estado === 'cerrado') ?? null
}

/**
 * Lo que quedó en el cajón en el último cierre (lo contado menos lo que se
 * llevó al cerrar); sin cierre anterior, lo que el sistema tiene anotado.
 */
export function montoPropuestoAlAbrir(
  cierres: readonly { estado: string; resumen: { saldoFinal: number } | null }[],
  /** `null` cuando el servidor no lo manda (quien abre no es administrador): se propone 0. */
  saldoAnotado: number | null,
  /** Lo que se llevó al cerrar ese último cierre (ver `seLlevoAlCerrar`). */
  seLlevo = 0,
): number {
  return montoSugeridoAlAbrir(ultimoCierreCerrado(cierres), seLlevo) ?? saldoAnotado ?? 0
}

/**
 * La clave del ajuste al abrir: una por INTENTO (vive lo que vive la ventana
 * de abrir). Un reintento de la misma ventana no duplica el ajuste, y una
 * apertura nueva el mismo día no se confunde con la anterior.
 */
export function claveDeApertura(cuentaId: string, ahora: number = Date.now(), azar: () => number = Math.random): string {
  return `apertura:${cuentaId}:${ahora}-${azar().toString(36).slice(2, 10)}`
}

/** Lo justo de `cajaApi` para abrir contando (así la regla se prueba sin red). */
export interface ApiParaAbrir {
  abrirCaja: (cuentaId: string, contado?: number) => Promise<{ saldoAlAbrir: number; ajusteAlAbrir?: number | null }>
  movimiento: (id: string, delta: number, concepto: string, medioPago?: string, referenciaId?: string) => Promise<unknown>
}

/**
 * ABRIR CON LO CONTADO, EN UN SOLO PASO DEL SERVIDOR.
 *
 * Antes la pantalla anotaba un ajuste con la diferencia entre lo contado y el
 * saldo del sistema, y recién después abría. Pero al cerrar con faltante la
 * caja seguía en lo que el sistema creía tener, así que a la mañana siguiente
 * ese mismo faltante volvía a salir como "faltó al abrir": el faltante dos
 * veces. Ahora el servidor recibe lo contado, deja la caja en lo contado al
 * cerrar, y al abrir compara contra eso, todo en la misma transacción.
 *
 * Con un servidor anterior (que no contesta `ajusteAlAbrir`) la caja abre con
 * lo anotado: la diferencia se anota justo después, dentro del turno, para que
 * lo que debería haber en el cajón sea lo contado igual.
 *
 * Devuelve con cuánto quedó la caja y la diferencia con lo anotado.
 */
export async function abrirContando(
  api: ApiParaAbrir,
  cuentaId: string,
  contado: number,
  clave: string,
): Promise<{ saldoAlAbrir: number; ajuste: number }> {
  const abierta = await api.abrirCaja(cuentaId, contado)
  if (typeof abierta.ajusteAlAbrir === 'number') {
    return { saldoAlAbrir: abierta.saldoAlAbrir, ajuste: abierta.ajusteAlAbrir }
  }
  const diferencia = contado - abierta.saldoAlAbrir
  if (diferencia !== 0) {
    await api.movimiento(
      cuentaId,
      diferencia,
      diferencia > 0
        ? 'Ajuste al abrir la caja: había más plata que la anotada'
        : 'Ajuste al abrir la caja: había menos plata que la anotada',
      'efectivo',
      clave,
    )
  }
  return { saldoAlAbrir: contado, ajuste: diferencia }
}

/**
 * SOLO SE REABRE EL ÚLTIMO CIERRE DEL LOCAL. El turno reabierto se cuenta desde
 * su apertura hasta ahora: reabrir el del martes con el miércoles ya cerrado
 * sumaba dos veces lo del miércoles. El servidor dice cuál es (`reabrible`);
 * uno anterior que no lo dice deja el botón como estaba y rechaza él.
 */
export function sePuedeReabrir(cierre: { estado: string; reabrible?: boolean }): boolean {
  return cierre.estado === 'cerrado' && cierre.reabrible !== false
}
