import { Column, Entity, Index, PrimaryColumn } from 'typeorm';

@Entity('compras_gastos')
// Gastos del mes de un local: el tablero y Reportes los piden así.
@Index('IDX_compras_gastos_local_fecha', ['tenantId', 'sucursalId', 'fecha'])
export class GastoTypeormEntity {
  @PrimaryColumn('uuid')
  id!: string;

  @Column('uuid', { name: 'tenant_id' })
  tenantId!: string;

  @Column('uuid', { name: 'proveedor_id', nullable: true })
  proveedorId!: string | null;

  @Column('uuid', { name: 'categoria_id' })
  categoriaId!: string;

  @Column('varchar', { length: 255 })
  descripcion!: string;

  @Column('date')
  fecha!: Date;

  @Column('int', { name: 'monto_total' })
  montoTotal!: number;

  @Column('varchar', { length: 50 })
  estado!: string;

  @Column('uuid', { name: 'cuenta_id', nullable: true })
  cuentaId!: string | null;

  @Column('varchar', { length: 50, name: 'medio_pago', nullable: true })
  medioPago!: string | null;

  /**
   * El local del gasto. `null` = General del negocio (no es de ningún local y
   * no se reparte). Ver `localDelGasto` y la migración `1785800100000`.
   */
  @Column('uuid', { name: 'sucursal_id', nullable: true })
  sucursalId!: string | null;

  /** Quién lo anotó (`null` en los de antes y en los automáticos). Migración `1785960200000`. */
  @Column('uuid', { name: 'registrado_por', nullable: true })
  registradoPor!: string | null;

  /** El IVA de la factura del gasto. NULL = sin factura (todos los de antes del 24-10-2026). */
  @Column('int', { name: 'iva_factura', nullable: true })
  ivaFactura!: number | null;
}
