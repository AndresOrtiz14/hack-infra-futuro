import { Column, Entity, Index, PrimaryColumn, OneToMany } from 'typeorm';
import { LineaCompraTypeormEntity } from './linea-compra.orm-entity';

@Entity('compras_facturas')
// La anulada libera su número: se puede volver a cargar el mismo papel bien. Y
// el tipo de papel cuenta: la boleta 100 y la factura 100 del mismo proveedor
// son dos papeles (migración LaFacturaAnuladaLiberaSuNumero).
@Index(
  'UQ_compras_facturas_folio_vigente',
  ['tenantId', 'proveedorId', 'tipoDocumento', 'numeroDocumento'],
  { unique: true, where: `"estado" <> 'anulada'` },
)
export class FacturaCompraTypeormEntity {
  @PrimaryColumn('uuid')
  id!: string;

  @Column('uuid', { name: 'tenant_id' })
  tenantId!: string;

  @Column('uuid', { name: 'proveedor_id' })
  proveedorId!: string;

  /**
   * En qué local se cargó (24-10-2026): ahí entró la mercadería. Se escribe al
   * crearla y no se toca después (pagarla desde otro local no la cambia de
   * local). `null` en las de antes de un negocio con varios locales.
   */
  @Column('uuid', { name: 'sucursal_id', nullable: true })
  sucursalId?: string | null;

  @Column('date')
  fecha!: Date;

  @Column('varchar', { length: 255, name: 'numero_documento', nullable: true })
  numeroDocumento!: string | null;

  /** 'factura' | 'boleta' | 'sin_documento'. Solo la factura da crédito fiscal. */
  @Column('varchar', { length: 20, name: 'tipo_documento', default: 'factura' })
  tipoDocumento!: string;

  @Column('varchar', { length: 50 })
  estado!: string;

  @Column('uuid', { name: 'cuenta_id', nullable: true })
  cuentaId!: string | null;

  @Column('varchar', { length: 50, name: 'medio_pago', nullable: true })
  medioPago!: string | null;

  @Column('int')
  neto!: number;

  @Column('int')
  iva!: number;

  @Column('int')
  total!: number;

  /** Lo que la factura cobra aparte del neto y el IVA (impuesto a las bebidas, etc.). */
  @Column('int', { name: 'otros_impuestos', default: 0 })
  otrosImpuestos!: number;

  /**
   * El impuesto a las bebidas por código, con su tasa: `[{ codigo: '24',
   * tasa: 31.5, monto: 3150 }]`. En jsonb y no en tabla aparte por lo mismo que
   * la lista mayorista del producto: son uno o dos renglones que se leen
   * siempre con su factura. null en las compras sin ILA y en las anteriores al
   * 18-10-2026, que solo guardaban el total en `otros_impuestos`.
   */
  @Column('jsonb', { name: 'ila_por_codigo', nullable: true })
  ilaPorCodigo!: Array<{ codigo: string; tasa: number; monto: number }> | null;

  /**
   * Entró desde el XML del proveedor. Entonces `neto`, `iva`, `otros_impuestos`
   * y `total` son los que declaró el documento y no se derivan de los renglones.
   */
  @Column('boolean', { name: 'desde_xml', default: false })
  desdeXml!: boolean;

  /** Hasta cuándo hay para pagarla. Las facturas anteriores a la columna no la tienen. */
  @Column('date', { name: 'fecha_vencimiento', nullable: true })
  fechaVencimiento!: string | null;

  /** Los pagos parciales, en orden. Las facturas anteriores a la columna no tienen ninguno. */
  @Column('jsonb', { name: 'abonos', default: () => "'[]'" })
  abonos!: Array<{ id: string; fecha: string; monto: number; cuentaId: string; medioPago: string }>;

  /** Solo la nota de crédito: la factura que corrige. */
  @Column('uuid', { name: 'factura_referencia_id', nullable: true })
  facturaReferenciaId!: string | null;

  /** Solo la nota de crédito: si la mercadería volvió al proveedor. */
  @Column('boolean', { name: 'devuelve_mercaderia', default: false })
  devuelveMercaderia!: boolean;

  @OneToMany(() => LineaCompraTypeormEntity, (linea) => linea.factura, { cascade: true })
  lineas!: LineaCompraTypeormEntity[];
}
