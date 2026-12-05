import { EntityManager } from 'typeorm';
import { MovimientoCtaCte } from '../../../domain/entities/movimiento-cta-cte.entity';
import { MovimientoCtaCteOrmEntity } from './movimiento-cta-cte.orm-entity';
import { movimientoCtaCteDesdeOrm } from './tesoreria-orm.mapper';

/**
 * Lectura de `tesoreria_movimientos_cta_cte`, el kardex hijo de
 * `CuentaCorrienteCliente` (RN-01). Los movimientos son INMUTABLES por
 * dominio: nunca se editan ni se borran, solo se agregan.
 *
 * Acá vivía `guardarMovimientos`, un "borrar todo e insertar todo" del kardex
 * completo. Ya no lo llamaba ningún camino que mueva plata (todos pasan por
 * `aplicarMovimientoAtomico`, que solo INSERTA lo nuevo bajo lock), pero
 * seguía siendo un DELETE de todo el historial de deuda de un cliente
 * esperando a que alguien lo usara por costumbre. El libro no se reescribe
 * nunca: que no exista la función que puede hacerlo.
 */
export async function cargarMovimientos(manager: EntityManager, cuentaCorrienteId: string): Promise<MovimientoCtaCte[]> {
  const filas = await manager.find(MovimientoCtaCteOrmEntity, { where: { cuentaCorrienteId } });
  return filas.map(movimientoCtaCteDesdeOrm);
}
