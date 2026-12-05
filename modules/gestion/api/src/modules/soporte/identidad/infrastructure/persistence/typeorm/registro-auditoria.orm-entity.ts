import { Column, Entity, PrimaryColumn } from 'typeorm';

@Entity('identidad_auditoria')
export class RegistroAuditoriaTypeOrmEntity {
  @PrimaryColumn('uuid')
  id!: string;

  @Column({ name: 'tenant_id', type: 'uuid' })
  tenantId!: string;

  @Column({ name: 'usuario_id', type: 'uuid', nullable: true })
  usuarioId!: string | null;

  @Column({ name: 'usuario_nombre', type: 'varchar', length: 255, nullable: true })
  usuarioNombre!: string | null;

  @Column({ type: 'varchar', length: 50 })
  accion!: string;

  @Column({ type: 'varchar', length: 100 })
  entidad!: string;

  @Column({ name: 'objeto_id', type: 'varchar', length: 255, nullable: true })
  objetoId!: string | null;

  @Column({ type: 'text' })
  detalle!: string;

  @Column({ name: 'occurred_on', type: 'timestamp with time zone' })
  occurredOn!: Date;

  // Desde la migración LaBitacoraSabeQuienYDonde (1785810000000). Todas admiten
  // vacío: las filas anteriores no las tienen y no se inventan.

  @Column({ type: 'varchar', length: 80, nullable: true })
  que!: string | null;

  @Column({ name: 'sucursal_id', type: 'uuid', nullable: true })
  sucursalId!: string | null;

  @Column({ type: 'jsonb', nullable: true })
  datos!: Record<string, unknown> | null;

  @Column({ type: 'varchar', length: 10, nullable: true })
  origen!: string | null;

  @Column({ name: 'clave_unica', type: 'varchar', length: 300, nullable: true })
  claveUnica!: string | null;
}
