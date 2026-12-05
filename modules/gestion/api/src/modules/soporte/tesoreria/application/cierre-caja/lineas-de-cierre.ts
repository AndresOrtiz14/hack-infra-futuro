import { Money } from '@shared/domain/value-objects/money.vo';
import { ArqueoCalculado } from '../ports/arqueo-de-caja.port';
import { LineaDeCierre, MedioDeCierre } from '../../domain/value-objects/linea-de-cierre.vo';

/** Lo esperado por medio de cierre, más cuántos cobros lo componen. */
export interface EsperadoPorMedio {
  medio: MedioDeCierre;
  esperado: number;
  cantidadDeCobros: number;
}

/** Lo esperado por medio de PAGO (débito y crédito separados), para el arqueo en vivo. */
export interface EsperadoPorMedioDePago {
  medio: 'efectivo' | 'debito' | 'credito' | 'transferencia' | 'cheque';
  esperado: number;
  cantidadDeCobros: number;
}

/**
 * LA ÚNICA CUENTA DEL ESPERADO POR MEDIO. La usan el arqueo en vivo y el cierre
 * definitivo: así el número que el cajero vio en la pantalla es exactamente el
 * que se congela (NF-1: el servidor calcula, el cajero declara).
 *
 * - `efectivo` es lo del CAJÓN: fondo + entradas − salidas en efectivo. Sale
 *   del kardex de la cuenta de efectivo, como siempre.
 * - `debito`, `credito`, `transferencia` y `cheque` salen de los COBROS del
 *   turno (no del kardex de una cuenta): con C1 la tarjeta entró a "Transbank
 *   por cobrar", no al cajón, y en una instalación vieja puede haber cobros a
 *   medio migrar (C2-RN3).
 *
 * Solo aparecen los medios con movimiento, salvo efectivo que aparece siempre:
 * el cajón se cuenta aunque no haya entrado nada.
 */
export function esperadoPorMedioDePago(calculado: ArqueoCalculado, saldoInicial: number): EsperadoPorMedioDePago[] {
  const cobrado = (medio: string) => calculado.porMedio.find((c) => c.medio === medio);
  const lineas: EsperadoPorMedioDePago[] = [
    {
      medio: 'efectivo',
      esperado: saldoInicial + calculado.entradasEfectivo - calculado.salidasEfectivo,
      cantidadDeCobros: cobrado('efectivo')?.cantidadDeCobros ?? 0,
    },
  ];
  for (const medio of ['debito', 'credito', 'transferencia', 'cheque'] as const) {
    const c = cobrado(medio);
    if (c !== undefined && (c.monto > 0 || c.cantidadDeCobros > 0)) {
      lineas.push({ medio, esperado: c.monto, cantidadDeCobros: c.cantidadDeCobros });
    }
  }
  return lineas;
}

/**
 * Lo mismo, agrupado como se CIERRA: débito y crédito juntos en `tarjeta`,
 * porque el voucher de la máquina Transbank trae un solo total y el cajero
 * declara uno solo.
 */
export function esperadoPorMedio(calculado: ArqueoCalculado, saldoInicial: number): EsperadoPorMedio[] {
  const porPago = esperadoPorMedioDePago(calculado, saldoInicial);
  const lineas: EsperadoPorMedio[] = [];
  let tarjeta: EsperadoPorMedio | null = null;
  for (const l of porPago) {
    if (l.medio === 'debito' || l.medio === 'credito') {
      tarjeta ??= { medio: 'tarjeta', esperado: 0, cantidadDeCobros: 0 };
      tarjeta.esperado += l.esperado;
      tarjeta.cantidadDeCobros += l.cantidadDeCobros;
      continue;
    }
    lineas.push({ medio: l.medio, esperado: l.esperado, cantidadDeCobros: l.cantidadDeCobros });
  }
  // Orden fijo: efectivo, tarjeta, transferencia, cheque.
  const orden: MedioDeCierre[] = ['efectivo', 'tarjeta', 'transferencia', 'cheque'];
  if (tarjeta !== null) lineas.push(tarjeta);
  return lineas.sort((a, b) => orden.indexOf(a.medio) - orden.indexOf(b.medio));
}

/**
 * Cruza lo esperado con lo declarado y arma las líneas del cierre. Un medio
 * sin declaración queda con `declarado = null` ("no se declaró" no es "cero").
 * El efectivo siempre viene declarado: es `contado`.
 *
 * LO DECLARADO SIN VENTAS DETRÁS TAMBIÉN QUEDA: si la máquina dice $4.500 y el
 * sistema no vio ningún cobro con tarjeta, la línea sale con esperado cero y
 * sobra $4.500. Antes se botaba en silencio, y ese es el caso a investigar:
 * casi siempre es una venta con tarjeta que se anotó como efectivo.
 */
export function armarLineasDeCierre(
  esperados: EsperadoPorMedio[],
  contado: number,
  declarados: Array<{ medio: string; monto: number; operaciones?: number | null }> | undefined,
): LineaDeCierre[] {
  const declaracion = (medio: MedioDeCierre) => declarados?.find((x) => x.medio === medio);
  const declarado = (medio: MedioDeCierre): Money | null => {
    if (medio === 'efectivo') return Money.desdePesos(contado);
    const d = declaracion(medio);
    return d === undefined ? null : Money.desdePesos(d.monto);
  };
  const orden: MedioDeCierre[] = ['efectivo', 'tarjeta', 'transferencia', 'cheque'];
  const conDeclaracionSola: EsperadoPorMedio[] = orden
    .filter((medio) => medio !== 'efectivo' && !esperados.some((e) => e.medio === medio))
    .filter((medio) => (declaracion(medio)?.monto ?? 0) > 0)
    .map((medio) => ({ medio, esperado: 0, cantidadDeCobros: 0 }));
  return [...esperados, ...conDeclaracionSola]
    .sort((a, b) => orden.indexOf(a.medio) - orden.indexOf(b.medio))
    .map((e) =>
      LineaDeCierre.crear({
        medio: e.medio,
        esperado: Money.desdePesos(e.esperado),
        declarado: declarado(e.medio),
        // C3: las operaciones del voucher, solo tienen sentido en tarjeta.
        operaciones: e.medio === 'tarjeta' ? (declaracion(e.medio)?.operaciones ?? null) : null,
      }),
    );
}
