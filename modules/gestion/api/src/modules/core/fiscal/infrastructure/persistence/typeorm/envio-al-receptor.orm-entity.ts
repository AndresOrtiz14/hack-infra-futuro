import { Column, Entity, PrimaryColumn } from 'typeorm';

/** Lo que se le mandó al cliente de cada documento. Una fila por documento. */
@Entity({ name: 'fiscal_envios_al_receptor' })
export class EnvioAlReceptorOrmEntity {
  @PrimaryColumn('uuid')
  id!: string;

  @Column({ name: 'tenant_id', type: 'uuid' })
  tenantId!: string;

  @Column({ name: 'dte_id', type: 'uuid' })
  dteId!: string;

  @Column({ name: 'documento_origen_id', type: 'uuid' })
  documentoOrigenId!: string;

  @Column({ type: 'varchar', length: 20 })
  estado!: string;

  @Column({ type: 'varchar', length: 255, nullable: true })
  correo!: string | null;

  @Column({ type: 'integer', default: 0 })
  intentos!: number;

  @Column({ type: 'varchar', length: 300, nullable: true })
  motivo!: string | null;

  @Column({ name: 'enviado_en', type: 'timestamptz', nullable: true })
  enviadoEn!: Date | null;

  @Column({ name: 'actualizado_en', type: 'timestamptz' })
  actualizadoEn!: Date;

  /** Cuántas veces se reenvió a mano en `diaDeLosReenvios` (tope por día). */
  @Column({ name: 'reenvios_del_dia', type: 'integer', default: 0 })
  reenviosDelDia!: number;

  @Column({ name: 'dia_de_los_reenvios', type: 'date', nullable: true })
  diaDeLosReenvios!: string | null;
}
