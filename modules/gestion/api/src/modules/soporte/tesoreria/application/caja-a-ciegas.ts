import { ArqueoDTO } from './cierre-caja/consultar-arqueo.use-case';
import { EsperadoPorMedio, EsperadoPorMedioDePago } from './cierre-caja/lineas-de-cierre';
import { CobroDelTurno } from './ports/arqueo-de-caja.port';

/**
 * EL CAJERO CUENTA A CIEGAS TAMBIÉN POR LA API.
 *
 * El 18-10-2026 se decidió que lo que debería haber en el cajón, las ventas en
 * efectivo y con tarjeta del turno, y si faltó o sobró los ve solo un
 * administrador: el cajero cuenta, cierra, y el resultado le llega después. La
 * pantalla ya lo escondía, pero el arqueo y las cuentas se lo seguían mandando
 * entero al navegador: con las herramientas del navegador (o un `curl` con su
 * sesión) el cajero leía la cifra antes de contar, y el conteo dejaba de ser un
 * control.
 *
 * Acá se le saca, en el servidor, a quien no es administrador:
 * - del arqueo, todo lo que suma o deja deducir lo esperado del efectivo y de
 *   la tarjeta (entradas, salidas, lo esperado por medio, el detalle de los
 *   cobros con tarjeta y la sugerencia de levantada, que es lo esperado menos
 *   el fondo fijo);
 * - de las cuentas de tipo caja, el saldo (el saldo del cajón ES lo esperado)
 *   y el saldo que deja cada movimiento del kardex.
 *
 * Se queda lo que el cajero necesita para trabajar: con cuánto abrió (lo contó
 * él), qué pasos tiene el cierre (cuántos cobros hubo por medio, no cuánto), si
 * hay demasiado efectivo (el aviso para sacar plata, que es sí o no), y las
 * transferencias y cheques uno por uno, que se cotejan contra los comprobantes
 * y no se cuentan en el cajón. El banco no es un cajón que se cuente: su saldo
 * se sigue viendo.
 *
 * El servidor calcula y graba igual el descuadre; el administrador lo ve todo.
 */

const MEDIOS_QUE_SE_COTEJAN = new Set(['transferencia', 'cheque']);

export interface ArqueoACiegasDTO
  extends Omit<
    ArqueoDTO,
    | 'entradas'
    | 'salidas'
    | 'entradasEfectivo'
    | 'salidasEfectivo'
    | 'enCajon'
    | 'otrosMedios'
    | 'ventasDelDia'
    | 'sugerenciaDeLevantada'
    | 'porMedio'
    | 'lineas'
  > {
  entradas: null;
  salidas: null;
  entradasEfectivo: null;
  salidasEfectivo: null;
  enCajon: null;
  otrosMedios: null;
  ventasDelDia: null;
  sugerenciaDeLevantada: null;
  porMedio: Array<Omit<EsperadoPorMedioDePago, 'esperado'> & { esperado: number | null }>;
  lineas: Array<Omit<EsperadoPorMedio, 'esperado'> & { esperado: number | null }>;
  detalle: CobroDelTurno[];
  /** Avisa que los números del cajón vienen escondidos. */
  aCiegas: true;
}

export function arqueoACiegas(arqueo: ArqueoDTO): ArqueoACiegasDTO {
  const esconder = <T extends { medio: string; esperado: number }>(l: T) => ({
    ...l,
    esperado: MEDIOS_QUE_SE_COTEJAN.has(l.medio) ? l.esperado : null,
  });
  return {
    ...arqueo,
    entradas: null,
    salidas: null,
    entradasEfectivo: null,
    salidasEfectivo: null,
    enCajon: null,
    otrosMedios: null,
    ventasDelDia: null,
    sugerenciaDeLevantada: null,
    porMedio: arqueo.porMedio.map(esconder),
    lineas: arqueo.lineas.map(esconder),
    detalle: arqueo.detalle.filter((c) => MEDIOS_QUE_SE_COTEJAN.has(c.medio)),
    aCiegas: true,
  };
}

/**
 * Una cuenta para quien no es administrador: si es un cajón, sin su saldo.
 *
 * Pero CON `enCero`: eliminar o desactivar una cuenta exige que esté en $0, y
 * sin el saldo la pantalla del cajero dejaba el botón apagado para siempre,
 * aunque la caja estuviera vacía. Saber si está en cero (sí o no) no dice
 * cuánto debería haber.
 */
export function cuentaACiegas<T extends { tipo: string; saldo: number }>(
  cuenta: T,
): Omit<T, 'saldo'> & { saldo: number | null; enCero?: boolean } {
  return cuenta.tipo === 'caja' ? { ...cuenta, saldo: null, enCero: cuenta.saldo === 0 } : cuenta;
}

/**
 * Lo que se anota a mano en la caja (sacar, poner, pasar a otra cuenta, pagar
 * un gasto, y sus anulaciones): eso lo hizo una persona y lo tiene que poder
 * ver y anular con su monto. Lo demás (ventas, fiado, servicios, devoluciones,
 * redondeos) es lo que, sumado, da lo que debería haber.
 */
const ANOTADO_A_MANO = ['retiro:', 'ajuste-manual:', 'levantada:', 'gasto:', 'gasto-anulacion:', 'anula-retiro:', 'anula-ajuste-manual:'];

function esAnotadoAMano(referenciaId: string | null): boolean {
  return referenciaId !== null && ANOTADO_A_MANO.some((prefijo) => referenciaId.startsWith(prefijo));
}

/**
 * El kardex de un cajón para quien no es administrador.
 *
 * Sin el saldo que deja cada movimiento (sumado, es lo esperado). Y con el
 * turno abierto, desde su apertura, también sin el MONTO de lo que no se anotó
 * a mano: la venta en efectivo de $12.000 se ve como venta, pero sin los
 * $12.000. Antes el saldo iba escondido y los montos no, y el cajero sumaba
 * las ventas del kardex más lo que abrió y tenía lo esperado antes de contar.
 * Sus propios retiros y ajustes sí traen el monto: los necesita para
 * reconocerlos y anularlos, y sin las ventas no sirven para calcular nada.
 * Cerrado el turno, el kardex de ese tramo vuelve a mostrar los montos.
 */
export function movimientosACiegas<T extends { saldoResultante: number; delta: number; fecha: string; referenciaId: string | null }>(
  movimientos: readonly T[],
  turnoAbiertoDesde: Date | null = null,
): Array<Omit<T, 'saldoResultante' | 'delta'> & { saldoResultante: null; delta: number | null }> {
  const desde = turnoAbiertoDesde?.getTime() ?? null;
  return movimientos.map((m) => {
    const delTurno = desde !== null && new Date(m.fecha).getTime() >= desde;
    return { ...m, saldoResultante: null, delta: delTurno && !esAnotadoAMano(m.referenciaId) ? null : m.delta };
  });
}
