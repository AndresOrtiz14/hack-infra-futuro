import { Column, Entity, Index, PrimaryColumn } from 'typeorm';

/**
 * Fila ORM de `MovimientoCtaCte`, entidad hija inmutable de
 * `CuentaCorrienteCliente` (el kardex, RN-01 de spec.md). Tabla:
 * `tesoreria_movimientos_cta_cte`. `referenciaId` se indexa: los event
 * handlers la usan tanto para chequear idempotencia (¿ya se aplicó este
 * documento?) como para resolver la cuenta dueña cuando el evento de origen
 * no trae el `clienteId` directo (ver `on-nota-credito-emitida.handler.ts`).
 */
@Entity({ name: 'tesoreria_movimientos_cta_cte' })
@Index(['tenantId'])
@Index(['cuentaCorrienteId'])
@Index(['referenciaId'])
export class MovimientoCtaCteOrmEntity {
  @PrimaryColumn('uuid')
  id!: string;

  @Column({ name: 'tenant_id', type: 'uuid' })
  tenantId!: string;

  @Column({ name: 'cuenta_corriente_id', type: 'uuid' })
  cuentaCorrienteId!: string;

  @Column({ type: 'varchar', length: 10 })
  tipo!: string;

  @Column({ type: 'integer' })
  monto!: number;

  @Column({ type: 'varchar', length: 15 })
  origen!: string;

  @Column({ name: 'referencia_id', type: 'varchar', length: 160 })
  referenciaId!: string;

  @Column({ type: 'timestamptz' })
  fecha!: Date;

  /**
   * En qué local se fió o se cobró (24-10-2026). `null` en los de antes de un
   * negocio con varios locales, y en los hechos desde "Todos los locales".
   */
  @Column({ name: 'sucursal_id', type: 'uuid', nullable: true })
  sucursalId!: string | null;
}
