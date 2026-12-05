import { Column, Entity, Index, PrimaryColumn } from 'typeorm';

/**
 * Cómo llama cada proveedor a cada producto tuyo.
 *
 * Único por negocio, proveedor y texto: el mismo artículo de la misma lista de
 * precios no puede apuntar a dos productos distintos, porque entonces la
 * propuesta sería una moneda al aire.
 *
 * Sin clave foránea al producto, igual que la línea de compra y que los códigos
 * alternativos: el emparejamiento es una ayuda para escribir, no un dato
 * contable, y no tiene por qué impedir que alguien limpie su catálogo.
 */
@Entity('compras_emparejamientos')
@Index(['tenantId', 'proveedorId', 'textoNormalizado'], { unique: true })
export class EmparejamientoTypeormEntity {
  @PrimaryColumn('uuid')
  id!: string;

  @Column({ name: 'tenant_id', type: 'uuid' })
  tenantId!: string;

  @Column({ name: 'proveedor_id', type: 'uuid' })
  proveedorId!: string;

  @Column({ name: 'texto_normalizado', type: 'varchar', length: 255 })
  textoNormalizado!: string;

  @Column({ name: 'producto_id', type: 'uuid' })
  productoId!: string;

  /** Si venía en bultos la última vez. Null: se aprendió antes de recordarlo. */
  @Column({ name: 'en_bultos', type: 'boolean', nullable: true })
  enBultos!: boolean | null;

  /** En qué presentación del producto venía la última vez, o null. */
  @Column({ name: 'presentacion_id', type: 'uuid', nullable: true })
  presentacionId!: string | null;

  @Column({ name: 'actualizado_el', type: 'timestamptz' })
  actualizadoEl!: Date;
}
