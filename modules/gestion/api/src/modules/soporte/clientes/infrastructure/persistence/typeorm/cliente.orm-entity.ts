import { Column, Entity, Index, PrimaryColumn } from 'typeorm';

@Entity('clientes_clientes')
@Index(['tenantId', 'rut'], { unique: true, where: 'rut IS NOT NULL' })
export class ClienteTypeOrmEntity {
  @PrimaryColumn('uuid')
  id!: string;

  @Column({ name: 'tenant_id', type: 'uuid' })
  tenantId!: string;

  @Column({ type: 'varchar', length: 255 })
  nombre!: string;

  @Column({ type: 'varchar', length: 20, nullable: true })
  rut!: string | null;

  @Column({ name: 'razon_social', type: 'varchar', length: 255 })
  razonSocial!: string;

  @Column({ type: 'varchar', length: 255, nullable: true })
  giro!: string | null;

  /** La dirección FISCAL: la que se imprime en la factura. */
  @Column({ type: 'varchar', length: 255, nullable: true })
  direccion!: string | null;

  /**
   * La dirección de ENTREGA, que puede ser otra (oficina que factura, bodega
   * que recibe). Antes no existía y se perdía al guardar.
   */
  @Column({ name: 'direccion_contacto', type: 'varchar', length: 255, nullable: true })
  direccionContacto!: string | null;

  @Column({ type: 'varchar', length: 255, nullable: true })
  comuna!: string | null;

  @Column({ type: 'varchar', length: 255, nullable: true })
  ciudad!: string | null;

  @Column({ type: 'varchar', length: 255, nullable: true })
  email!: string | null;

  @Column({ type: 'varchar', length: 50, nullable: true })
  telefono!: string | null;

  /** La casilla donde el cliente recibe sus facturas electrónicas (la que declaró ante el SII). */
  @Column({ name: 'correo_intercambio', type: 'varchar', length: 255, nullable: true })
  correoIntercambio!: string | null;

  @Column({ name: 'es_consumidor_final', type: 'boolean', default: false })
  esConsumidorFinal!: boolean;

  @Column({ type: 'boolean', default: true })
  activo!: boolean;

  @Column({ type: 'text', default: '' })
  notas!: string;

  /**
   * Hasta cuánto se le fía, en pesos. `null` = sin tope.
   *
   * `null` y 0 son cosas distintas: 0 es "a este no se le fía nada".
   */
  @Column({ name: 'tope_fiado', type: 'integer', nullable: true })
  topeFiado!: number | null;
}
