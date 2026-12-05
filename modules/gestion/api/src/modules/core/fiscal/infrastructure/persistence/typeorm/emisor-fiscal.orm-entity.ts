import { Column, Entity, PrimaryColumn } from 'typeorm';

/**
 * Datos fiscales del emisor, UNO por tenant (por eso `tenant_id` es la PK y no
 * hay índice aparte: la clave ya es el criterio de búsqueda).
 *
 * `actividad_economica` se guarda como texto separado por comas, igual que la
 * variable de entorno `EMISOR_ACTECO` que reemplaza, para no introducir un
 * tipo array de Postgres solo para esto.
 */
@Entity({ name: 'fiscal_emisores' })
export class EmisorFiscalOrmEntity {
  @PrimaryColumn({ name: 'tenant_id', type: 'uuid' })
  tenantId!: string;

  @Column({ type: 'varchar', length: 12 })
  rut!: string;

  @Column({ name: 'razon_social', type: 'varchar', length: 200 })
  razonSocial!: string;

  @Column({ type: 'varchar', length: 200 })
  giro!: string;

  @Column({ name: 'actividad_economica', type: 'varchar', length: 200 })
  actividadEconomica!: string;

  @Column({ name: 'direccion_origen', type: 'varchar', length: 200 })
  direccionOrigen!: string;

  @Column({ name: 'comuna_origen', type: 'varchar', length: 100 })
  comunaOrigen!: string;

  /** 'YYYY-MM-DD', o '0' en certificación (misma convención que el env). */
  @Column({ name: 'fecha_resolucion', type: 'varchar', length: 10 })
  fechaResolucion!: string;

  @Column({ name: 'numero_resolucion', type: 'integer' })
  numeroResolucion!: number;
}
