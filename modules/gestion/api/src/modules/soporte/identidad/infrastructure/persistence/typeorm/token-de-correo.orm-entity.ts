import { Column, CreateDateColumn, Entity, Index, PrimaryColumn } from 'typeorm';

/**
 * Los enlaces que viajan por correo: verificar el correo y recuperar la clave.
 *
 * Guarda el HASH del token y no el token, por el mismo motivo que las
 * contraseñas: si mañana se filtra un respaldo, con lo que hay en esta columna
 * no se entra a ninguna cuenta.
 */
@Entity({ name: 'identidad_tokens_correo' })
@Index(['usuarioId', 'uso'])
export class TokenDeCorreoTypeOrmEntity {
  @PrimaryColumn('uuid')
  id!: string;

  @Column({ name: 'tenant_id', type: 'uuid' })
  tenantId!: string;

  @Column({ name: 'usuario_id', type: 'uuid' })
  usuarioId!: string;

  @Column({ type: 'varchar', length: 24 })
  uso!: string;

  @Index({ unique: true })
  @Column({ name: 'token_hash', type: 'varchar', length: 64 })
  tokenHash!: string;

  @Column({ name: 'expira_el', type: 'timestamptz' })
  expiraEl!: Date;

  @Column({ name: 'usado_el', type: 'timestamptz', nullable: true })
  usadoEl!: Date | null;

  /** A qué correo se mandó (29-11-2026). `null` en los de antes. */
  @Column({ type: 'varchar', length: 255, nullable: true })
  correo!: string | null;

  @CreateDateColumn({ name: 'fecha_creacion', type: 'timestamptz' })
  fechaCreacion!: Date;
}
