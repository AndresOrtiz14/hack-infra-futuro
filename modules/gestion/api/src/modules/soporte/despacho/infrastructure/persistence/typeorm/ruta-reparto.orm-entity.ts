import { Column, Entity, Index, PrimaryColumn } from 'typeorm';

@Entity({ name: 'despacho_rutas' })
@Index(['tenantId', 'sucursalId', 'fecha'])
export class RutaRepartoOrmEntity {
  @PrimaryColumn('uuid')
  id!: string;

  @Column({ name: 'tenant_id', type: 'uuid' })
  tenantId!: string;

  @Column({ name: 'sucursal_id', type: 'uuid' })
  sucursalId!: string;

  @Column({ type: 'varchar', length: 120 })
  nombre!: string;

  @Column({ type: 'date' })
  fecha!: string;

  @Column({ type: 'varchar', length: 15 })
  estado!: string;

  @Column({ name: 'repartidor_id', type: 'uuid', nullable: true })
  repartidorId!: string | null;
}

/** Cada parada tiene estado propio y cambia sola: por eso es tabla y no un jsonb. */
@Entity({ name: 'despacho_rutas_paradas' })
@Index(['rutaId'])
export class ParadaRutaOrmEntity {
  @PrimaryColumn('uuid')
  id!: string;

  @Column({ name: 'ruta_id', type: 'uuid' })
  rutaId!: string;

  @Column({ name: 'pedido_id', type: 'uuid' })
  pedidoId!: string;

  @Column({ type: 'integer' })
  orden!: number;

  @Column({ type: 'varchar', length: 15 })
  estado!: string;

  @Column({ type: 'text', nullable: true })
  notas!: string | null;

  /**
   * LO QUE COBRÓ EN LA PUERTA. `null` = no cobró.
   *
   * Es lo que hacía que la plata del día viajara en un cuaderno.
   */
  @Column({ type: 'integer', nullable: true })
  cobrado!: number | null;

  /** Con qué le pagaron: sin esto la rendición no se cuenta contra el cajón. */
  @Column({ name: 'medio_pago', type: 'varchar', length: 20, nullable: true })
  medioPago!: string | null;

  /** Los cajones que dejó en ese cliente. */
  @Column({ name: 'envases_dejados', type: 'integer', default: 0 })
  envasesDejados!: number;

  /** Los vacíos que trajo de vuelta de ese cliente. */
  @Column({ name: 'envases_recuperados', type: 'integer', default: 0 })
  envasesRecuperados!: number;

  /**
   * Lo que el cliente NO se quedó, por producto.
   *
   * `jsonb` y no una tabla aparte: es una lista corta que siempre se lee entera
   * con su parada, y nunca se consulta por su cuenta.
   */
  @Column({ type: 'jsonb', nullable: true })
  devoluciones!: Array<{ productoId: string; cantidad: number }> | null;
}
