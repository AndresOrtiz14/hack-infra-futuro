import { Column, Entity, Index, PrimaryColumn } from 'typeorm';

/**
 * Los OTROS códigos de barra con los que la pistola encuentra un producto.
 *
 * El principal sigue viviendo en `catalogo_productos.codigo`, que es el que se
 * muestra en los listados y viaja al documento. Acá van los equivalentes: el
 * envase viejo y el nuevo, el importado y el nacional, la promo del proveedor.
 *
 * Único por tenant, igual que el principal: dos productos que comparten un
 * código rompen la búsqueda por lector, que es justamente lo que esto viene a
 * arreglar.
 */
@Entity('catalogo_producto_codigos')
@Index(['tenantId', 'codigo'], { unique: true })
@Index(['productoId'])
export class CodigoProductoOrmEntity {
  @PrimaryColumn('uuid')
  id!: string;

  @Column({ name: 'tenant_id', type: 'uuid' })
  tenantId!: string;

  @Column({ name: 'producto_id', type: 'uuid' })
  productoId!: string;

  @Column({ type: 'varchar', length: 100 })
  codigo!: string;

  /**
   * De qué presentación es (la caja, el six-pack), o `null` si es un código
   * equivalente del producto suelto. Viven en la misma tabla para que el mismo
   * índice único impida que la caja y otro producto compartan código.
   */
  @Column({ name: 'presentacion_id', type: 'uuid', nullable: true })
  presentacionId!: string | null;
}
