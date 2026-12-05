import { EntityManager } from 'typeorm';
import { Money } from '@shared/domain/value-objects/money.vo';
import { Cobro } from '../../../domain/entities/cobro.entity';
import { ImputacionCobro } from '../../../domain/entities/imputacion-cobro.entity';
import { ImputacionExcedePendienteException } from '../../../tesoreria.exceptions';
import { ImputacionCobroOrmEntity } from './imputacion-cobro.orm-entity';
import { imputacionCobroAOrm, imputacionCobroDesdeOrm } from './tesoreria-orm.mapper';
import { pendientePorVentaConManager } from './saldo-pendiente-venta.query';

/**
 * Persistencia de `tesoreria_imputaciones_cobro`, entidad hija de `Cobro`.
 * Mismo patrón que `lineas-venta.store.ts` en `ventas`: borra todas las
 * imputaciones del cobro y reinserta las actuales, dentro de la MISMA
 * transacción que la fila del cobro (el manager lo pasa el caller — nunca se
 * abre transacción propia acá).
 */
export async function guardarImputaciones(
  manager: EntityManager,
  cobroId: string,
  imputaciones: ReadonlyArray<ImputacionCobro>,
): Promise<void> {
  await manager.delete(ImputacionCobroOrmEntity, { cobroId });
  if (imputaciones.length === 0) {
    return;
  }
  const filas = imputaciones.map((i) => imputacionCobroAOrm(i, cobroId));
  await manager.insert(ImputacionCobroOrmEntity, filas);
}

/**
 * "NO IMPUTAR MÁS DE LO QUE LA VENTA DEBE", pero comprobado ADENTRO de la
 * sección crítica.
 *
 * EL PROBLEMA QUE CIERRA: la regla ya existía en el dominio (RN-09), pero se
 * comprobaba contra una foto tomada fuera de toda transacción. Dos cobros
 * paralelos sobre la misma boleta de $10.000 —el mostrador y la oficina
 * registrando la transferencia del mismo cliente— leían pendiente $10.000 los
 * dos, los dos pasaban, y la venta quedaba con $20.000 imputados: la caja con
 * plata que nadie sabe explicar y el cliente con un saldo a favor que no
 * existe.
 *
 * EL CANDADO es un advisory lock transaccional POR VENTA (no hay fila de
 * venta en tesorería que lockear: la venta vive en otro módulo). Se toman
 * ORDENADOS por id de venta —dos cobros con imputaciones cruzadas se
 * esperarían para siempre si cada uno tomara primero la suya— y recién con
 * ellos puestos se recalcula el pendiente y se valida. El que llega segundo
 * ve las imputaciones que el primero acaba de commitear.
 *
 * La venta sin cargo registrado sigue fuera del mapa a propósito: de esa no
 * se puede afirmar nada, y frenar un cobro con la plata sobre el mostrador es
 * peor que aceptar lo declarado (misma decisión que el caso de uso).
 */
export async function validarImputacionesBajoCandado(
  manager: EntityManager,
  tenantId: string,
  cobro: Cobro,
): Promise<void> {
  const ventaIds = [...new Set(cobro.imputaciones.map((i) => i.ventaId.toString()))].sort();
  for (const ventaId of ventaIds) {
    // `hashtextextended` colapsa la clave a los 64 bits que pide el advisory
    // lock; la clave lleva el tenant para que dos negocios no compartan candado.
    await manager.query(`SELECT pg_advisory_xact_lock(hashtextextended($1, 0))`, [
      `${tenantId}:imputa-venta:${ventaId}`,
    ]);
  }
  const pendientes = await pendientePorVentaConManager(manager, tenantId, ventaIds);
  for (const imputacion of cobro.imputaciones) {
    const pendiente = pendientes.get(imputacion.ventaId.toString());
    if (pendiente !== undefined && imputacion.monto.pesos > pendiente) {
      throw new ImputacionExcedePendienteException(
        imputacion.ventaId.toString(),
        imputacion.monto,
        Money.desdePesos(pendiente),
      );
    }
  }
}

export async function cargarImputaciones(manager: EntityManager, cobroId: string): Promise<ImputacionCobro[]> {
  const filas = await manager.find(ImputacionCobroOrmEntity, { where: { cobroId } });
  return filas.map(imputacionCobroDesdeOrm);
}

/** Carga imputaciones de varios cobros de una sola consulta (evita N+1 al listar). */
export async function cargarImputacionesBatch(
  manager: EntityManager,
  cobroIds: string[],
): Promise<Map<string, ImputacionCobro[]>> {
  const mapa = new Map<string, ImputacionCobro[]>();
  if (cobroIds.length === 0) {
    return mapa;
  }
  const filas = await manager
    .createQueryBuilder(ImputacionCobroOrmEntity, 'i')
    .where('i.cobro_id IN (:...ids)', { ids: cobroIds })
    .getMany();
  for (const fila of filas) {
    const lista = mapa.get(fila.cobroId) ?? [];
    lista.push(imputacionCobroDesdeOrm(fila));
    mapa.set(fila.cobroId, lista);
  }
  return mapa;
}
