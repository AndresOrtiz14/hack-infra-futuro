import { EntityManager } from 'typeorm';
import { MovimientoCuenta } from '../../../domain/entities/movimiento-cuenta.entity';
import { MovimientoCuentaOrmEntity } from './movimiento-cuenta.orm-entity';
import { movimientoCuentaAOrm } from './tesoreria-orm.mapper';

/**
 * Persistencia de `tesoreria_movimientos_caja`, el testigo de cada movimiento
 * de `Cuenta`. Mismo patrón que `imputaciones-cobro.store.ts`: el manager lo
 * pasa el caller y acá NUNCA se abre una transacción propia — la fila del
 * kardex y el saldo tienen que commitearse juntos.
 */

export async function existeMovimientoCajaConReferencia(
  manager: EntityManager,
  tenantId: string,
  referenciaId: string,
): Promise<boolean> {
  const fila = await manager.findOne(MovimientoCuentaOrmEntity, { where: { tenantId, referenciaId } });
  return fila !== null;
}

/**
 * Reclama la referencia e inserta el testigo. `true` = la fila entró; `false` =
 * otra transacción del mismo tenant ya tomó esa referencia **para otra cuenta**
 * (si fuera la misma cuenta, el chequeo bajo lock la habría visto antes) y no
 * se escribió nada.
 *
 * Tres detalles que sostienen esto y que no son obvios:
 *  - `orUpdate` con overwrite vacío, NO `.orIgnore(...)`: la implementación de
 *    `orIgnore` hace `onIgnore = !!statement`, o sea que colapsa el predicado a
 *    `true` y emite un `ON CONFLICT DO NOTHING` pelado que además se tragaría
 *    conflictos de clave primaria. Así se emite el conflict target explícito.
 *  - El target lleva nombres de COLUMNA, no propiedades del ORM.
 *  - `.returning(['id'])` es OBLIGATORIO: `id` es `@PrimaryColumn` sin
 *    generación, así que TypeORM no agrega RETURNING solo, y sin él `raw`
 *    vendría vacío insertara o no. El claim quedaría roto EN SILENCIO: ningún
 *    movimiento se aplicaría jamás.
 *  - El predicado del índice parcial y el del ON CONFLICT tienen que ser
 *    idénticos en texto, o Postgres no reconoce el índice.
 */
export async function insertarMovimientoCaja(
  manager: EntityManager,
  tenantId: string,
  movimiento: MovimientoCuenta,
  /** El local de la cuenta, para el movimiento hecho desde "Todos los locales" (24-10-2026). */
  localDeLaCuenta: string | null = null,
): Promise<boolean> {
  const resultado = await manager
    .createQueryBuilder()
    .insert()
    .into(MovimientoCuentaOrmEntity)
    .values(movimientoCuentaAOrm(movimiento, tenantId, localDeLaCuenta))
    .orUpdate([], ['tenant_id', 'referencia_id'], { indexPredicate: '"referencia_id" IS NOT NULL' })
    .returning(['id'])
    .execute();
  return resultado.raw.length > 0;
}
