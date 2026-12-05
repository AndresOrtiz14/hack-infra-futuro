import { Column, Entity, Index, PrimaryColumn } from 'typeorm';

/**
 * Fila ORM de `ConexionPos`: la cuenta del negocio en un proveedor de máquinas.
 *
 * La credencial va en `bytea` CIFRADA con el cofre, igual que la firma
 * electrónica: con ella se cobra plata en nombre del comercio. `token_vence_el`
 * va aparte y en claro solo para que el barrido encuentre las que vencen sin
 * tener que descifrar todas.
 */
@Entity({ name: 'pagos_conexiones' })
@Index(['tenantId'])
export class ConexionPosOrmEntity {
  @PrimaryColumn('uuid')
  id!: string;

  @Column({ name: 'tenant_id', type: 'uuid' })
  tenantId!: string;

  @Column({ type: 'varchar', length: 20 })
  proveedor!: string;

  @Column({ type: 'varchar', length: 15 })
  estado!: string;

  /** 'oauth' | 'api_key' | 'ninguna': cómo leer `credencial_cifrada`. */
  @Column({ name: 'tipo_credencial', type: 'varchar', length: 10 })
  tipoCredencial!: string;

  @Column({ name: 'credencial_cifrada', type: 'bytea', nullable: true })
  credencialCifrada!: Buffer | null;

  @Column({ name: 'token_vence_el', type: 'timestamptz', nullable: true })
  tokenVenceEl!: Date | null;

  @Column({ type: 'varchar', length: 150, nullable: true })
  cuenta!: string | null;

  @Column({ name: 'cuenta_proveedor_id', type: 'varchar', length: 64, nullable: true })
  cuentaProveedorId!: string | null;

  @Column({ type: 'varchar', length: 300, nullable: true })
  motivo!: string | null;

  @Column({ name: 'creada_el', type: 'timestamptz' })
  creadaEl!: Date;

  @Column({ name: 'actualizada_el', type: 'timestamptz' })
  actualizadaEl!: Date;

  @Column({ name: 'desconectada_el', type: 'timestamptz', nullable: true })
  desconectadaEl!: Date | null;

  @Column({ type: 'integer', default: 0 })
  version!: number;
}
