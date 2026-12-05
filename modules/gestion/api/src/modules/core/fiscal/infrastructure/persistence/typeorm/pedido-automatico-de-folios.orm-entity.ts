import { Column, Entity, PrimaryColumn } from 'typeorm';

/**
 * Fila ORM de `PedidoAutomaticoDeFolios` (migración 1785730000000). Una por
 * tipo de documento por negocio, y esa es la clave.
 */
@Entity({ name: 'fiscal_pedido_automatico_folios' })
export class PedidoAutomaticoDeFoliosOrmEntity {
  @PrimaryColumn({ name: 'tenant_id', type: 'varchar', length: 100 })
  tenantId!: string;

  @PrimaryColumn({ name: 'tipo_dte', type: 'integer' })
  tipoDte!: number;

  @Column({ type: 'boolean', default: false })
  activo!: boolean;

  @Column({ type: 'integer' })
  cantidad!: number;

  @Column({ name: 'cada_dias', type: 'integer' })
  cadaDias!: number;

  @Column({ name: 'proxima_revision', type: 'timestamptz', nullable: true })
  proximaRevision!: Date | null;

  @Column({ name: 'ultimo_intento_en', type: 'timestamptz', nullable: true })
  ultimoIntentoEn!: Date | null;

  /** 'pedido' | 'rechazado' | 'error'. */
  @Column({ name: 'ultimo_resultado', type: 'varchar', length: 20, nullable: true })
  ultimoResultado!: string | null;

  @Column({ name: 'ultimo_desde', type: 'integer', nullable: true })
  ultimoDesde!: number | null;

  @Column({ name: 'ultimo_hasta', type: 'integer', nullable: true })
  ultimoHasta!: number | null;

  @Column({ name: 'ultimo_mensaje', type: 'text', nullable: true })
  ultimoMensaje!: string | null;

  @Column({ name: 'fallos_seguidos', type: 'integer', default: 0 })
  fallosSeguidos!: number;

  /** El candado: desde cuándo una vuelta del proceso está pidiendo. Null = libre. */
  @Column({ name: 'pidiendo_desde', type: 'timestamptz', nullable: true })
  pidiendoDesde!: Date | null;

  /** Cuándo guardó el dueño su elección por última vez. La vuelta del proceso no la toca. */
  @Column({ name: 'actualizado_en', type: 'timestamptz', default: () => 'now()' })
  actualizadoEn!: Date;
}
