import { Column, Entity, Index, PrimaryColumn } from 'typeorm';

/** Fila ORM de `Cuenta` (caja, cuenta bancaria o billetera digital). Tabla: `tesoreria_cajas`. */
@Entity({ name: 'tesoreria_cajas' })
@Index(['tenantId'])
export class CuentaOrmEntity {
  @PrimaryColumn('uuid')
  id!: string;

  @Column({ name: 'tenant_id', type: 'uuid' })
  tenantId!: string;

  @Column({ type: 'varchar', length: 150 })
  nombre!: string;

  @Column({ type: 'varchar', length: 20 })
  tipo!: string;

  /**
   * El local dueño de la caja. `null` = del negocio.
   *
   * Las cajas de efectivo son de UN local (nadie comparte el cajón del dinero);
   * el banco y las billeteras son del negocio y se usan desde cualquiera. Ver
   * la migración `1784640000000-CajaPorSucursal`.
   */
  @Column({ name: 'sucursal_id', type: 'uuid', nullable: true })
  sucursalId!: string | null;

  @Column({ name: 'saldo_actual', type: 'integer' })
  saldoActual!: number;

  @Column({ type: 'boolean' })
  activa!: boolean;

  /** La caja del uso diario. A lo más una por tenant (lo sostiene el caso de uso). */
  @Column({ name: 'es_principal', type: 'boolean', default: false })
  esPrincipal!: boolean;

  /** Para qué se usa (ref a `tesoreria_categorias_caja`). Null = sin categorizar. */
  @Column({ name: 'categoria_id', type: 'uuid', nullable: true })
  categoriaId!: string | null;

  /** Con cuánto queda el cajón al cerrar. Null = el negocio no usa fondo fijo. */
  @Column({ name: 'fondo_fijo', type: 'integer', nullable: true })
  fondoFijo!: number | null;

  /** Desde cuánto avisar que conviene levantar plata. Null = sin aviso. */
  @Column({ name: 'tope_de_efectivo', type: 'integer', nullable: true })
  topeDeEfectivo!: number | null;
}
