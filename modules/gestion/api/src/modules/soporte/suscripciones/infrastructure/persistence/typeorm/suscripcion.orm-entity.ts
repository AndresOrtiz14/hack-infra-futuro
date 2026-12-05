import { Column, Entity, PrimaryColumn } from 'typeorm';

/**
 * La suscripción con tarjeta de cada negocio (O3-RF11). Una por negocio.
 *
 * DE LA TARJETA SOLO MARCA Y ÚLTIMOS 4 (O3-RN2). El número, el vencimiento y
 * todo lo demás lo guarda la pasarela; acá no hay columna donde pudiera caer
 * por error.
 */
@Entity('suscripciones_suscripciones')
export class SuscripcionOrmEntity {
  @PrimaryColumn('uuid')
  id!: string;

  @Column({ name: 'tenant_id', type: 'uuid' })
  tenantId!: string;

  @Column({ type: 'varchar', length: 20 })
  proveedor!: string;

  @Column({ type: 'varchar', length: 20 })
  plan!: string;

  /** Cada cuánto cobra: `mensual` o `anual`. Las de antes del 11-10-2026 son todas mensuales. */
  @Column({ type: 'varchar', length: 10, default: 'mensual' })
  periodicidad!: string;

  @Column({ type: 'varchar', length: 20 })
  estado!: string;

  @Column({ name: 'cliente_externo_id', type: 'varchar', length: 100, nullable: true })
  clienteExternoId!: string | null;

  @Column({ name: 'suscripcion_externa_id', type: 'varchar', length: 100, nullable: true })
  suscripcionExternaId!: string | null;

  @Column({ name: 'tarjeta_marca', type: 'varchar', length: 40, nullable: true })
  tarjetaMarca!: string | null;

  @Column({ name: 'tarjeta_ultimos4', type: 'varchar', length: 4, nullable: true })
  tarjetaUltimos4!: string | null;

  @Column({ name: 'proximo_cobro', type: 'timestamptz', nullable: true })
  proximoCobro!: Date | null;

  /** El origen del front desde donde se pidió pagar, ya validado: ahí vuelve el navegador. */
  @Column({ name: 'origen_de_vuelta', type: 'varchar', length: 200, nullable: true })
  origenDeVuelta!: string | null;

  /** La inscripción de tarjeta sin resolver: con este token se pregunta si la vuelta no llega. */
  @Column({ name: 'inscripcion_token', type: 'varchar', length: 200, nullable: true })
  inscripcionToken!: string | null;

  @Column({ name: 'inscripcion_pedida_el', type: 'timestamptz', nullable: true })
  inscripcionPedidaEl!: Date | null;

  /** Hasta cuándo va (o fue) el mes gratis del plan anual. Se da una vez por negocio. */
  @Column({ name: 'mes_gratis_hasta', type: 'timestamptz', nullable: true })
  mesGratisHasta!: Date | null;

  /** El cobro anual que ya se le avisó al dueño: su fecha. El aviso sale una vez por cobro. */
  @Column({ name: 'aviso_renovacion_para', type: 'timestamptz', nullable: true })
  avisoDeRenovacionPara!: Date | null;

  @Column({ name: 'creada_el', type: 'timestamptz' })
  creadaEl!: Date;

  @Column({ name: 'actualizada_el', type: 'timestamptz' })
  actualizadaEl!: Date;

  @Column({ name: 'cancelada_el', type: 'timestamptz', nullable: true })
  canceladaEl!: Date | null;
}
