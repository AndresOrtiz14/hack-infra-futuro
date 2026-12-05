import { Column, Entity, PrimaryColumn, ManyToOne, JoinColumn } from 'typeorm';
import { FacturaCompraTypeormEntity } from './factura-compra.orm-entity';

@Entity('compras_facturas_lineas')
export class LineaCompraTypeormEntity {
  @PrimaryColumn('uuid')
  id!: string;

  @Column('uuid', { name: 'factura_id' })
  facturaId!: string;

  @Column('uuid', { name: 'producto_id' })
  productoId!: string;

  @Column('varchar', { length: 255 })
  descripcion!: string;

  /**
   * Tres decimales, como el stock (`numeric(14,3)`): con dos, 0,125 kg de
   * jamón quedaba en 0,13 (migración LaCompraGuardaElOrdenYTresDecimales).
   */
  @Column('decimal', { precision: 14, scale: 3 })
  cantidad!: number;

  @Column('int', { name: 'precio_unitario' })
  precioUnitario!: number;

  /** Lo que se tiró al abrir el cajón; se pagó igual y sale como merma. */
  @Column('decimal', { precision: 14, scale: 3, default: 0 })
  descartado!: number;

  /**
   * El lugar del renglón en la factura, desde 0. La referencia de cada entrada
   * de stock es `compra:{factura}:{renglón}`, así que leerlos en otro orden
   * cambiaba qué renglón era cuál al ver la recepción o reintentar uno. `null`
   * en los renglones de antes de la columna.
   */
  @Column('int', { nullable: true })
  orden!: number | null;

  /**
   * `true` si `cantidad` está en bultos ("2 sacos") en vez de en la unidad de
   * venta. Lo guarda la línea y no se recalcula: es lo que el proveedor
   * facturó, y el documento tiene que seguir diciendo lo mismo dentro de un
   * año aunque cambie la presentación del producto.
   */
  @Column('boolean', { name: 'en_bultos', default: false })
  enBultos!: boolean;

  /** En qué presentación del producto vino (la caja de 24), o null. Sin FK, como el producto. */
  @Column('uuid', { name: 'presentacion_id', nullable: true })
  presentacionId!: string | null;

  /** El impuesto adicional que es costo (bebidas), del renglón entero, en pesos. */
  @Column('int', { name: 'impuesto_adicional', default: 0 })
  impuestoAdicional!: number;

  /**
   * De qué código es ese impuesto ('24' licores, '25' vinos...). null en los
   * renglones sin ILA y en los anteriores al 18-10-2026.
   */
  @Column('varchar', { name: 'codigo_ila', length: 3, nullable: true })
  codigoIla!: string | null;

  @Column('varchar', { length: 10, name: 'tasa_iva' })
  tasaIva!: string;

  @ManyToOne(() => FacturaCompraTypeormEntity, (factura) => factura.lineas, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'factura_id' })
  factura!: FacturaCompraTypeormEntity;
}
