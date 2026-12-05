import { Column, Entity, PrimaryColumn } from 'typeorm';

/** El cobro mensual de los adicionales de un plan anual: uno por negocio y período. */
@Entity('suscripciones_cobros_de_adicionales')
export class CobroDeAdicionalesOrmEntity {
  @PrimaryColumn('uuid')
  id!: string;

  @Column({ name: 'tenant_id', type: 'uuid' })
  tenantId!: string;

  @Column({ name: 'periodo_desde', type: 'date' })
  periodoDesde!: string;

  @Column({ type: 'int' })
  monto!: number;

  @Column({ type: 'varchar', length: 45 })
  referencia!: string;

  @Column({ type: 'varchar', length: 20 })
  estado!: string;

  @Column({ type: 'int', default: 0 })
  intentos!: number;

  @Column({ name: 'orden_de_pago', type: 'varchar', length: 100, nullable: true })
  ordenDePago!: string | null;

  @Column({ name: 'ultimo_intento_el', type: 'timestamptz', nullable: true })
  ultimoIntentoEl!: Date | null;

  @Column({ name: 'creado_el', type: 'timestamptz' })
  creadoEl!: Date;

  @Column({ name: 'actualizado_el', type: 'timestamptz' })
  actualizadoEl!: Date;
}
