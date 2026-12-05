import { Money } from '@shared/domain/value-objects/money.vo';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { EventPublisher } from '@shared/application/event-publisher';
import { MovimientoCuenta } from '../../domain/entities/movimiento-cuenta.entity';
import { MedioPago } from '../../domain/value-objects/medio-pago.vo';
import { CuentaRepository } from '../../domain/repositories/cuenta.repository';

/**
 * EL DESCUADRE DEL CIERRE QUEDA ANOTADO EN LA CAJA, y la caja queda en lo contado.
 *
 * Antes el cierre guardaba "faltaron $1.000" en su resumen pero la cuenta seguía
 * diciendo lo que el sistema creía tener. A la mañana siguiente la pantalla
 * comparaba lo contado al abrir contra ese saldo viejo y anotaba OTRA VEZ los
 * mismos $1.000 como "faltó al abrir": el mismo faltante salía en dos papeles.
 *
 * Ahora, al cerrar, la diferencia entra al kardex como un movimiento en efectivo
 * con referencia `descuadre-cierre:{cierreId}` (una sola vez por cierre). Cae
 * DESPUÉS de la hora del cierre, así que no toca el turno que se cerró ni el que
 * viene, y el saldo queda igual a lo que se contó.
 *
 * Los cierres de antes de este arreglo no tienen ese movimiento y no se tocan:
 * el último de cada caja lo asienta la apertura siguiente, con la misma
 * referencia (ver `AbrirCajaAtomicoStore`).
 */
export const PREFIJO_REFERENCIA_DESCUADRE = 'descuadre-cierre:';
/** Al reabrir, el descuadre asentado se deshace: el turno vuelve a contarse entero. */
export const PREFIJO_REFERENCIA_ANULA_DESCUADRE = 'anula-descuadre-cierre:';

export function referenciaDelDescuadre(cierreId: string): string {
  return `${PREFIJO_REFERENCIA_DESCUADRE}${cierreId}`;
}

/** "Descuadre al cerrar: faltaron $1.000" o "sobraron $500". */
export function conceptoDelDescuadre(descuadre: number, cuando: 'al cerrar' | 'del cierre anterior' = 'al cerrar'): string {
  const monto = `$${Math.abs(descuadre).toLocaleString('es-CL')}`;
  return `Descuadre ${cuando}: ${descuadre < 0 ? 'faltaron' : 'sobraron'} ${monto}`;
}

/**
 * Anota un movimiento en efectivo con referencia propia, una sola vez. Devuelve
 * `true` si quedó anotado ahora (o ya estaba), `false` si la caja no existe.
 */
export async function anotarEnEfectivo(
  cuentas: CuentaRepository,
  publisher: EventPublisher,
  input: { cuentaId: UniqueEntityId; delta: number; concepto: string; referenciaId: string; fecha?: Date },
): Promise<boolean> {
  if (input.delta === 0) return true;
  const delta = Money.desdePesos(input.delta);
  const resultado = await cuentas.aplicarMovimientoAtomico(input.cuentaId, input.referenciaId, (cuenta) => {
    cuenta.aplicarMovimiento(delta, input.concepto);
    return MovimientoCuenta.crear({
      cuentaId: cuenta.id,
      delta,
      concepto: input.concepto,
      saldoResultante: cuenta.saldo,
      referenciaId: input.referenciaId,
      medioPago: MedioPago.desdeCodigo('efectivo'),
      ...(input.fecha ? { fecha: input.fecha } : {}),
    });
  });
  if (resultado.estado === 'cuenta-no-encontrada') return false;
  if (resultado.estado === 'aplicado') {
    await publisher.publish(resultado.cuenta.pullDomainEvents());
  }
  return true;
}

/** El ajuste al abrir: mismo texto que escribían las pantallas, así el historial lo sigue reconociendo. */
export function conceptoDelAjusteAlAbrir(ajuste: number): string {
  return ajuste > 0
    ? 'Ajuste al abrir la caja: había más plata que la anotada'
    : 'Ajuste al abrir la caja: había menos plata que la anotada';
}

/**
 * LA PRIMERA APERTURA DE UNA CAJA NO ES UN AJUSTE (revisión del 28-11, hallazgo
 * 8). Sin ningún cierre antes no hay conteo con qué comparar: el negocio nuevo
 * que abría con $20.000 leía "había $20.000 más que lo anotado" en rojo, y lo
 * mismo salía impreso en el papel del cierre. El movimiento se anota igual (la
 * caja tiene que quedar en lo contado), con un concepto que no se lee como
 * diferencia.
 */
export function conceptoDeLaPrimeraApertura(contado: number): string {
  return `La caja partió con $${contado.toLocaleString('es-CL')} (primera apertura)`;
}

export function referenciaDelAjusteAlAbrir(cierreId: string): string {
  return `ajuste-apertura:${cierreId}`;
}

/** El descuadre de efectivo de un resumen guardado: lo contado menos lo que debía haber. */
export function descuadreDelResumen(r: {
  saldoFinal: number;
  saldoInicial: number;
  cobros: number;
  egresos: number;
}): number {
  return r.saldoFinal - (r.saldoInicial + r.cobros - r.egresos);
}

/**
 * LO QUE SE LLEVA AL CERRAR (03-11-2026). El cierre no preguntaba cuánto queda
 * en el cajón: el que cerraba con $39.700 y dejaba los $20.000 de sencillo de
 * siempre amanecía con un faltante en rojo de $19.700, que no era tal. Ahora
 * el cierre lo anota como retiro, y la caja de mañana parte en lo que quedó.
 */
export function referenciaDelRetiroAlCerrar(cierreId: string): string {
  return `retiro-al-cerrar:${cierreId}`;
}

/** Al reabrir, lo que se llevó al cerrar vuelve al cajón: el turno se vuelve a contar entero. */
export const PREFIJO_REFERENCIA_ANULA_RETIRO_AL_CERRAR = 'anula-retiro-al-cerrar:';

export function conceptoDelRetiroAlCerrar(monto: number): string {
  return `Retiro al cerrar la caja: $${monto.toLocaleString('es-CL')}`;
}
