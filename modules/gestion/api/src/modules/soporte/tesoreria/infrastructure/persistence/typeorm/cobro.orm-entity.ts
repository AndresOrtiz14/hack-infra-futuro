import { Column, Entity, Index, PrimaryColumn } from 'typeorm';

/**
 * Fila ORM de `Cobro`. El total NO se persiste (se deriva siempre de sus
 * imputaciones, RN-13 del dominio); las imputaciones viven en
 * `tesoreria_imputaciones_cobro` (ver `imputacion-cobro.orm-entity.ts`),
 * cargadas/guardadas aparte por el repositorio (mismo patrón que
 * `lineas_venta` en `ventas`).
 */
@Entity({ name: 'tesoreria_cobros' })
@Index(['tenantId'])
@Index(['clienteId'])
export class CobroOrmEntity {
  @PrimaryColumn('uuid')
  id!: string;

  @Column({ name: 'tenant_id', type: 'uuid' })
  tenantId!: string;

  /** Quién lo hizo. Nullable: los procesos automáticos no tienen usuario. */
  @Column({ name: 'usuario_id', type: 'uuid', nullable: true })
  usuarioId?: string | null;

  @Column({ name: 'cliente_id', type: 'uuid' })
  clienteId!: string;

  @Column({ name: 'cuenta_destino_id', type: 'uuid' })
  cuentaDestinoId!: string;

  @Column({ name: 'medio_pago', type: 'varchar', length: 20 })
  medioPago!: string;

  @Column({ type: 'timestamptz' })
  fecha!: Date;

  @Column({ type: 'varchar', length: 15 })
  estado!: string;

  @Column({ name: 'fecha_pago', type: 'timestamptz', nullable: true })
  fechaPago!: Date | null;

  /**
   * La clave con la que el que llama identifica UN intento de cobro.
   *
   * Dato de la SOLICITUD, no del negocio: no vive en el agregado. Mismo
   * patrón que `comprobantes_venta.clave_idempotencia` — un índice único
   * parcial (migración CobroClaveIdempotencia) hace que dos POST con la misma
   * clave dejen UN cobro, aunque entren en paralelo. Nullable porque el salón
   * ya viene con su propio `id` derivado y los clientes viejos no la mandan.
   */
  @Column({ name: 'clave_idempotencia', type: 'varchar', length: 100, nullable: true })
  claveIdempotencia?: string | null;

  /**
   * Lo que informó la máquina integrada, si el cobro pasó por ella (migración
   * 1785620000000). Los cuatro quedan en NULL en todo cobro digitado a mano.
   */
  @Column({ name: 'intento_pos_id', type: 'uuid', nullable: true })
  intentoPosId!: string | null;

  @Column({ type: 'varchar', length: 64, nullable: true })
  autorizacion!: string | null;

  @Column({ type: 'varchar', length: 30, nullable: true })
  marca!: string | null;

  @Column({ type: 'varchar', length: 4, nullable: true })
  ultimos4!: string | null;
}
