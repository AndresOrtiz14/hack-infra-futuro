import { Column, Entity, Index, PrimaryColumn } from 'typeorm';

/**
 * Fila ORM de `TerminalPos`. La máquina ya no guarda credencial: cuelga de una
 * conexión (`pagos_conexiones`), que la guarda cifrada con el cofre.
 */
@Entity({ name: 'pagos_terminales' })
@Index(['tenantId'])
export class TerminalPosOrmEntity {
  @PrimaryColumn('uuid')
  id!: string;

  @Column({ name: 'tenant_id', type: 'uuid' })
  tenantId!: string;

  @Column({ type: 'varchar', length: 120 })
  nombre!: string;

  @Column({ type: 'varchar', length: 20 })
  proveedor!: string;

  @Column({ type: 'varchar', length: 60 })
  serial!: string;

  /**
   * LA CREDENCIAL VIEJA, QUE YA NO SE ESCRIBE. Desde que la máquina cuelga de
   * una conexión, la API key vive en `pagos_conexiones`; la migración la copió
   * tal cual. La columna se borra en un despliegue siguiente, cuando ya no
   * quede código viejo corriendo que la lea.
   */
  @Column({ name: 'api_key_cifrada', type: 'bytea', nullable: true })
  apiKeyCifrada?: Buffer | null;

  /**
   * La conexión de la que cuelga. Nullable en la base solo para no romper al
   * proceso viejo durante la rotación del despliegue; el dominio la exige.
   */
  @Column({ name: 'conexion_id', type: 'uuid', nullable: true })
  conexionId!: string | null;

  @Column({ name: 'sucursal_id', type: 'uuid', nullable: true })
  sucursalId!: string | null;

  /** La cuenta de caja donde entra lo que cobra (M3-RF2). */
  @Column({ name: 'cuenta_id', type: 'uuid', nullable: true })
  cuentaId!: string | null;

  @Column({ type: 'boolean', default: true })
  activa!: boolean;
}
