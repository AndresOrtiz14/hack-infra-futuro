import { Column, Entity, Index, PrimaryColumn } from 'typeorm';

/** Fila ORM de `Pedido`. Sus líneas viven en `lineas_venta` con `documento_tipo = 'pedido'`. */
@Entity({ name: 'despacho_pedidos' })
@Index(['tenantId', 'sucursalId', 'estado'])
export class PedidoOrmEntity {
  @PrimaryColumn('uuid')
  id!: string;

  @Column({ name: 'tenant_id', type: 'uuid' })
  tenantId!: string;

  /** El local que lo toma y lo entrega. */
  @Column({ name: 'sucursal_id', type: 'uuid' })
  sucursalId!: string;

  @Column({ name: 'cliente_id', type: 'uuid' })
  clienteId!: string;

  @Column({ name: 'fecha_entrega', type: 'date' })
  fechaEntrega!: string;

  @Column({ type: 'varchar', length: 15 })
  estado!: string;

  @Column({ type: 'text', nullable: true })
  notas!: string | null;

  /** La venta o guía en la que terminó. `null` mientras no se entregó. */
  @Column({ name: 'documento_id', type: 'uuid', nullable: true })
  documentoId!: string | null;

  /**
   * A dónde se lleva, cuando no es la dirección de la ficha del cliente.
   *
   * El pedido de barrio entra por teléfono de alguien que no está en ninguna
   * ficha: dice su calle y corta.
   */
  @Column({ name: 'direccion_entrega', type: 'varchar', length: 200, nullable: true })
  direccionEntrega!: string | null;

  /** El teléfono al que se llama si nadie abre. Es la mitad del reparto. */
  @Column({ name: 'telefono_contacto', type: 'varchar', length: 40, nullable: true })
  telefonoContacto!: string | null;

  /** Quién lo lleva. `null` mientras no salió. */
  @Column({ name: 'repartidor_id', type: 'uuid', nullable: true })
  repartidorId!: string | null;
}
