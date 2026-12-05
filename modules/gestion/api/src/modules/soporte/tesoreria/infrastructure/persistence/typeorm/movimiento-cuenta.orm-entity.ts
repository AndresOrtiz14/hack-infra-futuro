import { Column, Entity, Index, PrimaryColumn } from 'typeorm';

/**
 * Fila ORM de `MovimientoCuenta` (kardex de `Cuenta`, append-only). Tabla:
 * `tesoreria_movimientos_caja`.
 *
 * Se escribe SIEMPRE dentro de la transacción de
 * `TypeOrmCuentaRepository.aplicarMovimientoAtomico`, junto con el saldo: el
 * repositorio del kardex es de solo lectura justamente para que no haya otra
 * puerta. `referencia_id` es opcional (null en los movimientos manuales vía
 * HTTP) y es la base de la idempotencia ante una reentrega del mismo evento
 * (camino rápido + outbox).
 */
@Entity({ name: 'tesoreria_movimientos_caja' })
@Index(['tenantId'])
@Index(['cuentaId'])
// ÚNICO y parcial (migración `1784550000000`): es la red de seguridad de la
// sección crítica de `TypeOrmCuentaRepository.aplicarMovimientoAtomico`. El
// chequeo bajo lock ya cubre "misma referencia, misma cuenta"; esto cubre lo
// que el lock no puede, que es la misma referencia sobre cuentas DISTINTAS.
// Parcial porque los movimientos manuales no llevan referencia.
@Index(['tenantId', 'referenciaId'], { unique: true, where: '"referencia_id" IS NOT NULL' })
export class MovimientoCuentaOrmEntity {
  @PrimaryColumn('uuid')
  id!: string;

  @Column({ name: 'tenant_id', type: 'uuid' })
  tenantId!: string;

  @Column({ name: 'cuenta_id', type: 'uuid' })
  cuentaId!: string;

  /**
   * Desde qué local se movió la plata. Va acá y no solo en la cuenta porque una
   * cuenta del negocio (el banco) recibe pagos de los dos locales, y el informe
   * del día tiene que poder separarlos.
   */
  @Column({ name: 'sucursal_id', type: 'uuid', nullable: true })
  sucursalId!: string | null;

  @Column({ type: 'integer' })
  delta!: number;

  @Column({ type: 'varchar', length: 200 })
  concepto!: string;

  @Column({ name: 'saldo_resultante', type: 'integer' })
  saldoResultante!: number;

  @Column({ type: 'timestamptz' })
  fecha!: Date;

  /** Con qué se movió la plata. Null = no aplica (apertura, ajuste manual). */
  @Column({ name: 'medio_pago', type: 'varchar', length: 20, nullable: true })
  medioPago!: string | null;

  @Column({ name: 'referencia_id', type: 'varchar', length: 200, nullable: true })
  referenciaId!: string | null;
}
