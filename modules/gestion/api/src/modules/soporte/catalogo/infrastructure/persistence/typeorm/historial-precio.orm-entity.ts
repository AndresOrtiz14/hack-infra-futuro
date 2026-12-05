import { Column, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';

/**
 * Un cambio de precio. Append-only: nunca se edita ni se borra, igual que el
 * kardex de stock — es el registro de lo que pasó, no un estado.
 */
@Entity({ name: 'catalogo_historial_precios' })
@Index(['tenantId', 'productoId'])
export class HistorialPrecioOrmEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ name: 'tenant_id', type: 'uuid' })
  tenantId!: string;

  @Column({ name: 'producto_id', type: 'uuid' })
  productoId!: string;

  @Column({ name: 'precio_anterior', type: 'integer' })
  precioAnterior!: number;

  @Column({ name: 'precio_nuevo', type: 'integer' })
  precioNuevo!: number;

  @Column({ type: 'timestamptz' })
  fecha!: Date;
}
