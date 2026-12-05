import { Entity, Column, PrimaryColumn, CreateDateColumn, OneToMany } from 'typeorm';
import { DominioOrmEntity } from './dominio.orm-entity';

@Entity('tenancy_tenants')
export class TenantOrmEntity {
  @PrimaryColumn('uuid')
  id!: string;

  @Column()
  nombre!: string;

  @Column({ unique: true })
  subdominio!: string;

  @Column({ type: 'varchar', length: 12, nullable: true })
  rut!: string | null;

  @Column()
  rubro!: string;

  @Column()
  plan!: string;

  @Column()
  estado!: string;

  @Column({ name: 'trial_hasta', type: 'timestamp', nullable: true })
  trialHasta!: Date | null;

  // --- O2: hasta cuándo está pagado y qué avisos ya salieron ---
  @Column({ name: 'sucursales_adicionales', type: 'int', default: 0 })
  sucursalesAdicionales!: number;

  @Column({ name: 'usuarios_adicionales', type: 'int', default: 0 })
  usuariosAdicionales!: number;

  @Column({ name: 'packs_de_usuarios', type: 'int', default: 0 })
  packsDeUsuarios!: number;

  /** Lo que queda cuando baje lo comprado: `{ sucursales, usuarios, packs }`. */
  @Column({ name: 'adicionales_proximos', type: 'jsonb', nullable: true })
  adicionalesProximos!: { sucursales: number; usuarios: number; packs: number } | null;

  @Column({ name: 'adicionales_bajan_el', type: 'timestamptz', nullable: true })
  adicionalesBajanEl!: Date | null;

  @Column({ name: 'pagado_hasta', type: 'timestamptz', nullable: true })
  pagadoHasta!: Date | null;

  @Column({ name: 'ultimo_umbral_avisado', type: 'smallint', nullable: true })
  ultimoUmbralAvisado!: number | null;

  @Column({ name: 'estado_antes_de_suspender', type: 'varchar', length: 20, nullable: true })
  estadoAntesDeSuspender!: string | null;

  @CreateDateColumn({ name: 'fecha_creacion' })
  fechaCreacion!: Date;

  @OneToMany(() => DominioOrmEntity, (dominio) => dominio.tenant, { cascade: true })
  dominios!: DominioOrmEntity[];

  /** Qué versión de los términos aceptó al registrarse. `null` en los negocios de antes. */
  @Column({ name: 'terminos_version', type: 'varchar', length: 40, nullable: true })
  terminosVersion!: string | null;

  @Column({ name: 'terminos_aceptados_el', type: 'timestamptz', nullable: true })
  terminosAceptadosEl!: Date | null;
}
