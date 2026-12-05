import { Column, Entity, Index, PrimaryColumn } from 'typeorm';

/** Fila ORM de `Notificacion`. `tipo` guarda el código del VO `TipoNotificacion`. */
@Entity({ name: 'notificaciones_notificaciones' })
@Index(['tenantId'])
@Index(['tenantId', 'destinatarioId'])
@Index(['tipo', 'referenciaId'])
export class NotificacionOrmEntity {
  @PrimaryColumn('uuid')
  id!: string;

  @Column({ name: 'tenant_id', type: 'uuid' })
  tenantId!: string;

  @Column({ type: 'varchar', length: 30 })
  tipo!: string;

  @Column({ type: 'varchar', length: 255 })
  titulo!: string;

  @Column({ type: 'text' })
  mensaje!: string;

  @Column({ name: 'datos_contexto', type: 'jsonb', nullable: true })
  datosContexto!: any | null;

  @Column({ type: 'varchar', length: 50, nullable: true })
  canal!: string | null;

  @Column({ name: 'destinatario_id', type: 'uuid', nullable: true })
  destinatarioId!: string | null;

  /** Id del agregado/evento de origen (idempotencia RN-02); null si se creó sin evento de origen. */
  @Column({ name: 'referencia_id', type: 'varchar', length: 150, nullable: true })
  referenciaId!: string | null;

  /** Leída para todos: lo de antes del 19-10-2026. Lo nuevo va en `notificaciones_lecturas`. */
  @Column({ type: 'boolean', default: false })
  leida!: boolean;

  @Column({ name: 'solo_administradores', type: 'boolean', default: false })
  soloAdministradores!: boolean;

  @Column({ name: 'sucursal_id', type: 'uuid', nullable: true })
  sucursalId!: string | null;

  @Column({ name: 'occurred_on', type: 'timestamptz' })
  occurredOn!: Date;
}
