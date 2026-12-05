import { Column, Entity, Index, PrimaryColumn } from 'typeorm';

/**
 * Fila ORM de `CuentaCorrienteCliente`. Tabla: `tesoreria_cuentas_corrientes`.
 * UNIQUE(tenant_id, cliente_id) — a lo más una cuenta corriente por cliente.
 * Los movimientos viven en `tesoreria_movimientos_cta_cte`
 * (ver `movimiento-cta-cte.orm-entity.ts`).
 */
@Entity({ name: 'tesoreria_cuentas_corrientes' })
@Index(['tenantId'])
@Index(['tenantId', 'clienteId'], { unique: true })
export class CuentaCorrienteClienteOrmEntity {
  @PrimaryColumn('uuid')
  id!: string;

  @Column({ name: 'tenant_id', type: 'uuid' })
  tenantId!: string;

  @Column({ name: 'cliente_id', type: 'uuid' })
  clienteId!: string;

  @Column({ name: 'saldo_deudor', type: 'integer' })
  saldoDeudor!: number;
}
