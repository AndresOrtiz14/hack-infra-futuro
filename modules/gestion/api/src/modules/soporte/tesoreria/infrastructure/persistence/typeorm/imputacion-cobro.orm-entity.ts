import { Column, Entity, Index, PrimaryColumn } from 'typeorm';

/** Fila ORM de `ImputacionCobro`, entidad hija de `Cobro`. Tabla: `tesoreria_imputaciones_cobro`. */
@Entity({ name: 'tesoreria_imputaciones_cobro' })
@Index(['cobroId'])
export class ImputacionCobroOrmEntity {
  @PrimaryColumn('uuid')
  id!: string;

  @Column({ name: 'cobro_id', type: 'uuid' })
  cobroId!: string;

  @Column({ name: 'venta_id', type: 'uuid' })
  ventaId!: string;

  @Column({ type: 'integer' })
  monto!: number;
}
