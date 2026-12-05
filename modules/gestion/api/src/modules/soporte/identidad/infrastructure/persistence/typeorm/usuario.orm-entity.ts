import { Column, Entity, PrimaryColumn } from 'typeorm';

@Entity('identidad_usuarios')
export class UsuarioTypeOrmEntity {
  @PrimaryColumn('uuid')
  id!: string;

  @Column({ name: 'tenant_id', type: 'uuid' })
  tenantId!: string;

  @Column({ type: 'varchar', length: 30 })
  username!: string;

  @Column({ type: 'varchar', length: 255, nullable: true })
  email!: string | null;

  @Column({ type: 'varchar', length: 255 })
  nombre!: string;

  /**
   * Qué porcentaje se lleva de lo que COBRA. `null` = no gana comisión.
   *
   * Sobre lo cobrado y no sobre lo vendido: lo que quedó fiado todavía no es
   * plata de nadie, y pagar comisión por eso es pagar dos veces si el cliente
   * después no paga.
   */
  @Column({ name: 'comision_porcentaje', type: 'numeric', precision: 5, scale: 2, nullable: true })
  comisionPorcentaje!: string | null;

  @Column({ name: 'password_hash', type: 'varchar', length: 255 })
  passwordHash!: string;

  @Column({ name: 'es_admin', type: 'boolean', default: false })
  esAdmin!: boolean;

  /** Quien creó el negocio: lo suyo lo toca solo él (19-10-2026). */
  @Column({ name: 'es_dueno', type: 'boolean', default: false })
  esDueno!: boolean;

  @Column({ type: 'boolean', default: true })
  activo!: boolean;

  @Column({ name: 'modulos_permitidos', type: 'jsonb', default: '[]' })
  modulosPermitidos!: string[];

  /**
   * En qué local trabaja. `null` = todos, que es lo que corresponde al admin y
   * lo que eran todos los usuarios cuando había un solo local.
   */
  @Column({ name: 'sucursal_id', type: 'uuid', nullable: true })
  sucursalId!: string | null;

  /**
   * Los OTROS locales donde trabaja, además del principal (24-10-2026). Vacío
   * para casi todos: quien trabaja en un solo local sigue como siempre.
   */
  @Column({ name: 'otros_locales', type: 'uuid', array: true, default: () => "'{}'" })
  otrosLocales!: string[];

  /**
   * Cuándo confirmó que el correo es suyo. `null` = todavía no.
   *
   * No bloquea nada: habilita recuperar la contraseña por correo. Sin esto,
   * cualquiera que escriba mal su correo al registrarse (o el de otro) le
   * estaría regalando el acceso a su cuenta.
   */
  @Column({ name: 'email_verificado_el', type: 'timestamptz', nullable: true })
  emailVerificadoEl!: Date | null;

  /**
   * Cuándo se le cambió la clave por última vez. `null` = nunca desde que
   * existe la columna. Las sesiones firmadas antes de esto ya no sirven.
   */
  @Column({ name: 'credenciales_cambiadas_el', type: 'timestamptz', nullable: true })
  credencialesCambiadasEl!: Date | null;
}
