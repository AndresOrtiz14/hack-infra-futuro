import { Column, Entity, Index } from 'typeorm';
import { TypeOrmEntityBase } from '@shared/infrastructure/persistence/typeorm/typeorm.entity.base';

@Entity('catalogo_productos')
@Index(['tenantId', 'codigo'], { unique: true, where: "codigo IS NOT NULL" })
@Index('UQ_catalogo_productos_sku', ['tenantId', 'sku'], { unique: true, where: 'sku IS NOT NULL' })
export class ProductoOrmEntity extends TypeOrmEntityBase {
  @Column({ name: 'tenant_id', type: 'uuid' })
  tenantId!: string;

  @Column({ type: 'varchar', length: 255 })
  nombre!: string;

  @Column({ type: 'varchar', length: 100, nullable: true })
  codigo!: string | null;

  /** El código propio del negocio, aparte del de barras. En mayúsculas; único por negocio. */
  @Column({ type: 'varchar', length: 40, nullable: true })
  sku!: string | null;

  /** La marca, para saber cuál se mueve y cuál está parada. */
  @Column({ type: 'varchar', length: 80, nullable: true })
  marca!: string | null;

  /** La categoría ("Cervezas", "Confites"): la góndola y el informe. Texto libre. */
  @Column({ type: 'varchar', length: 60, nullable: true })
  categoria!: string | null;

  @Column({ type: 'varchar', length: 50, default: '' })
  unidad!: string;

  @Column({ type: 'integer' })
  precio!: number;

  @Column({ type: 'integer', nullable: true })
  costo!: number | null;

  @Column({ name: 'tasa_iva_default', type: 'varchar', length: 2 })
  tasaIvaDefault!: string;

  @Column({ name: 'stock_minimo', type: 'decimal', precision: 10, scale: 3, default: 0 })
  stockMinimo!: number;

  @Column({ type: 'boolean', default: true })
  activo!: boolean;

  /** Lo que se cobra por el envase si el cliente no trae uno vacío. `null` = sin envase. */
  @Column({ name: 'deposito_envase', type: 'integer', nullable: true })
  depositoEnvase!: number | null;

  /** La segunda forma de vender lo mismo: "unidad" con su precio y su equivalencia. */
  @Column({ name: 'unidad_alternativa', type: 'varchar', length: 30, nullable: true })
  unidadAlternativa!: string | null;

  @Column({ name: 'precio_unidad_alternativa', type: 'integer', nullable: true })
  precioUnidadAlternativa!: number | null;

  @Column({
    name: 'equivalencia_unidad_alternativa',
    type: 'decimal',
    precision: 12,
    scale: 4,
    nullable: true,
  })
  equivalenciaUnidadAlternativa!: number | null;

  /**
   * La lista mayorista: desde tantas unidades, tanto el precio.
   *
   * En `jsonb` y no en tabla aparte: son tres o cuatro renglones que se leen
   * SIEMPRE con su producto y nunca se consultan por su cuenta.
   */
  @Column({ name: 'escalones_precio', type: 'jsonb', nullable: true })
  escalonesDePrecio!: Array<{ desde: number; precio: number }> | null;

  /** Lo mínimo que se puede llevar. null = se vende de a uno. */
  @Column({ name: 'minimo_de_venta', type: 'decimal', precision: 12, scale: 3, nullable: true })
  minimoDeVenta!: number | null;

  /** El pasillo o el rack donde está guardado. */
  @Column({ type: 'varchar', length: 60, nullable: true })
  ubicacion!: string | null;

  /**
   * El impuesto a las bebidas que paga, con el código del SII ('24', '25',
   * '26', '27', '271'). null = no paga. Se guarda el código y no la tasa.
   */
  @Column({ name: 'codigo_ila', type: 'varchar', length: 3, nullable: true })
  codigoIla!: string | null;

  /**
   * Pack de VENTA: cuántas unidades lleva el cliente y a qué precio.
   *
   * DESDE EL 24-10-2026 ESTAS COLUMNAS SON UN ESPEJO: lo que vale está en
   * `catalogo_producto_presentaciones`, y al guardar se escriben con lo que dice
   * esa lista (las de bulto, pack y unidad alternativa). Se borran más adelante;
   * mientras tanto el que las lea por SQL ve lo mismo que la API.
   */
  @Column({ name: 'unidades_por_pack', type: 'decimal', precision: 12, scale: 3, nullable: true })
  unidadesPorPack!: number | null;

  @Column({ name: 'precio_pack', type: 'integer', nullable: true })
  precioPack!: number | null;

  /** `true` si es bebida alcohólica: lo usa la restricción horaria de venta. */
  @Column({ name: 'es_alcohol', type: 'boolean', default: false })
  esAlcohol!: boolean;

  /** `true` para lo que arma la cocina: no lleva stock propio (bajan sus insumos). */
  @Column({ name: 'se_prepara', type: 'boolean', default: false })
  sePrepara!: boolean;

  /** El producto en que quedó esta ficha al juntarla como presentación, o `null`. */
  @Column({ name: 'juntado_en_id', type: 'uuid', nullable: true })
  juntadoEnId!: string | null;

  /** Cuánto de esa base trae una de esta ficha (6 latas por six-pack). */
  @Column({ name: 'juntado_equivalencia', type: 'decimal', precision: 12, scale: 4, nullable: true })
  juntadoEquivalencia!: number | string | null;

  /** Nombre del bulto con que se compra ("Saco de 25 kg"). `null` = no se fracciona. */
  @Column({ type: 'varchar', length: 60, nullable: true })
  presentacion!: string | null;

  /** Cuántas unidades de VENTA trae ese bulto. */
  @Column({
    name: 'unidades_por_bulto',
    type: 'decimal',
    precision: 12,
    scale: 3,
    nullable: true,
  })
  unidadesPorBulto!: number | null;
}
