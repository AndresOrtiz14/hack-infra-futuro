import { Column, Entity, Index } from 'typeorm';
import { TypeOrmEntityBase } from '@shared/infrastructure/persistence/typeorm/typeorm.entity.base';

@Entity('catalogo_precios_clientes')
@Index(['tenantId', 'productoId', 'clienteId'], { unique: true })
export class PrecioClienteOrmEntity extends TypeOrmEntityBase {
  @Column({ name: 'tenant_id', type: 'uuid' })
  tenantId!: string;

  @Column({ name: 'producto_id', type: 'uuid' })
  productoId!: string;

  @Column({ name: 'cliente_id', type: 'uuid' })
  clienteId!: string;

  @Column({ name: 'precio_override', type: 'integer' })
  precioOverride!: number;
}
