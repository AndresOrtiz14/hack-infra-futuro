import { Column, Entity, Index, PrimaryColumn } from 'typeorm';

/**
 * El encargo con seña. Va por LOCAL: la torta se retira donde se encargó.
 *
 * Los items van en `jsonb` y no en una tabla aparte: son una lista corta que
 * siempre se lee entera con su encargo y nunca se consulta por su cuenta.
 */
@Entity({ name: 'ventas_encargos' })
@Index(['tenantId', 'sucursalId', 'estado'])
export class EncargoOrmEntity {
  @PrimaryColumn('uuid')
  id!: string;

  @Column({ name: 'tenant_id', type: 'uuid' })
  tenantId!: string;

  @Column({ name: 'sucursal_id', type: 'uuid' })
  sucursalId!: string;

  @Column({ name: 'cliente_id', type: 'uuid' })
  clienteId!: string;

  /** Solo la fecha: el cliente dice "el sábado", no una hora exacta. */
  @Column({ name: 'fecha_retiro', type: 'date' })
  fechaRetiro!: string;

  @Column({ type: 'jsonb' })
  items!: Array<{
    productoId: string | null;
    descripcion: string;
    cantidad: number;
    precioUnitario: number;
  }>;

  /** Lo que dejó adelantado. Entra a la caja el día que lo deja. */
  @Column({ type: 'integer', default: 0 })
  senia!: number;

  @Column({ type: 'varchar', length: 12, default: 'pendiente' })
  estado!: string;

  @Column({ type: 'text', nullable: true })
  notas!: string | null;

  /** La venta que salió al retirarlo. */
  @Column({ name: 'documento_id', type: 'uuid', nullable: true })
  documentoId!: string | null;

  /** Las claves de los abonos sumados después de tomarlo, para no sumar dos veces el mismo. */
  @Column({ name: 'claves_de_abono', type: 'jsonb', default: () => "'[]'" })
  clavesDeAbono!: string[];

  /** Con qué entró cada peso del abono: `{ efectivo: 10000 }`. Vacío en los de antes de esto. */
  @Column({ name: 'abono_por_medio', type: 'jsonb', default: () => "'{}'" })
  abonoPorMedio!: Record<string, number>;

  /** Cuándo empezó la entrega que todavía no termina; null si nadie lo está entregando. */
  @Column({ name: 'entregando_desde', type: 'timestamptz', nullable: true })
  entregandoDesde!: Date | null;

  /** Qué se hizo con el abono al anular: 'devuelto', 'retenido' o 'sin_decir'; null si no se anuló (o de antes). */
  @Column({ name: 'abono_al_anular', type: 'varchar', length: 12, nullable: true })
  abonoAlAnular!: string | null;

  /** El intento del retiro que vale: la venta va con `encargo:<id>:<n>`; null = el primero (H3 del 03-12-2026). */
  @Column({ name: 'intento_del_retiro', type: 'integer', nullable: true })
  intentoDelRetiro!: number | null;
}
