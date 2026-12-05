import { Column, Entity, Index, PrimaryColumn } from 'typeorm';

/**
 * Las presentaciones de un producto: la lata, el six-pack, la caja; el saco de
 * 25 kg; la palta de a una. Ver `domain/presentaciones.ts`.
 *
 * Tabla aparte y no `jsonb` en el producto (como los escalones) porque sus
 * códigos de barras tienen que ser únicos en el negocio junto con los demás, y
 * eso lo sostiene el índice de `catalogo_producto_codigos`, donde viven.
 */
@Entity('catalogo_producto_presentaciones')
@Index('IDX_catalogo_presentacion_producto', ['productoId'])
export class PresentacionProductoOrmEntity {
  @PrimaryColumn('uuid')
  id!: string;

  @Column({ name: 'tenant_id', type: 'uuid' })
  tenantId!: string;

  @Column({ name: 'producto_id', type: 'uuid' })
  productoId!: string;

  @Column({ type: 'varchar', length: 60 })
  nombre!: string;

  /** Cuánto de la unidad base trae. `numeric` vuelve como texto: se lee con `Number`. */
  @Column({ type: 'decimal', precision: 12, scale: 4 })
  equivalencia!: number;

  /** Lo que se cobra por una. `null` = precio base por la equivalencia. */
  @Column({ type: 'integer', nullable: true })
  precio!: number | null;

  @Column({ name: 'para_vender', type: 'boolean', default: true })
  paraVender!: boolean;

  @Column({ name: 'para_comprar', type: 'boolean', default: false })
  paraComprar!: boolean;

  /** De qué ruta vieja vino ('bulto', 'pack', 'alternativa'), o null. */
  @Column({ type: 'varchar', length: 12, nullable: true })
  origen!: string | null;

  /** El orden en que se muestran, el de la ficha. */
  @Column({ type: 'integer', default: 0 })
  orden!: number;
}
