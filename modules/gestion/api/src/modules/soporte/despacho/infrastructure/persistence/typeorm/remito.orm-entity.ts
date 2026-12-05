import { Column, Entity, Index, PrimaryColumn } from 'typeorm';

/**
 * Fila ORM de `Remito`. Los ítems viven en `despacho_remitos_lineas` (ver
 * `item-remito.orm-entity.ts`), cargados/guardados aparte por el repositorio,
 * no vía relación de TypeORM (así el mapper controla el ciclo de vida exacto
 * que exige el dominio: `desdePersistencia` nunca dispara eventos ni valida
 * transiciones — mismo patrón que `ComprobanteVentaOrmEntity`).
 *
 * `numero` es el correlativo interno (RN-06), asignado recién al emitir; nulo
 * en borrador. El índice único (tenant_id, numero) evita que dos remitos del
 * mismo tenant terminen con el mismo correlativo — Postgres trata los NULL
 * como distintos entre sí, así que conviven muchos borradores sin número.
 */
@Entity({ name: 'despacho_remitos' })
@Index(['tenantId'])
@Index(['tenantId', 'numero'], { unique: true })
export class RemitoOrmEntity {
  @PrimaryColumn('uuid')
  id!: string;

  @Column({ name: 'tenant_id', type: 'uuid' })
  tenantId!: string;

  /** El local desde el que sale la mercadería. */
  @Column({ name: 'sucursal_id', type: 'uuid' })
  sucursalId!: string;

  @Column({ name: 'cliente_id', type: 'uuid' })
  clienteId!: string;

  @Column({ type: 'timestamptz' })
  fecha!: Date;

  @Column({ type: 'varchar', length: 15 })
  estado!: string;

  @Column({ type: 'integer', nullable: true })
  numero!: number | null;

  @Column({ name: 'venta_id', type: 'uuid', nullable: true })
  ventaId!: string | null;
}
