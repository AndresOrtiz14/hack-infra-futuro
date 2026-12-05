import { Column, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';

/**
 * Un cambio de costo, y de dónde salió.
 *
 * Append-only, igual que el historial de precios y que el kardex: es el
 * registro de lo que pasó, no un estado.
 *
 * Nació cuando el costo dejó de escribirse solo a mano. Mientras el único modo
 * de cambiarlo era que alguien lo tipeara, no hacía falta anotar nada: el que
 * lo cambió sabía que lo cambió. Desde que una compra lo recalcula sola, el
 * costo se mueve sin que nadie lo toque, y un número que se mueve solo y no
 * deja rastro es exactamente lo que hace que el dueño deje de creerle al
 * sistema.
 *
 * `origen` es lo que hace útil el rastro: "lo cambié yo" y "lo cambió la
 * factura del martes" son dos respuestas distintas a la misma pregunta.
 */
@Entity({ name: 'catalogo_historial_costos' })
@Index(['tenantId', 'productoId'])
@Index(['tenantId', 'referenciaId'], { unique: true, where: '"referencia_id" IS NOT NULL' })
export class HistorialCostoOrmEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ name: 'tenant_id', type: 'uuid' })
  tenantId!: string;

  @Column({ name: 'producto_id', type: 'uuid' })
  productoId!: string;

  /** `null` cuando el producto no tenía costo cargado: esta fue la primera vez. */
  @Column({ name: 'costo_anterior', type: 'integer', nullable: true })
  costoAnterior!: number | null;

  @Column({ name: 'costo_nuevo', type: 'integer' })
  costoNuevo!: number;

  /** 'manual', 'compra' o 'importacion'. */
  @Column({ type: 'varchar', length: 20 })
  origen!: string;

  @Column({ type: 'timestamptz' })
  fecha!: Date;

  /**
   * La referencia de la entrada de stock que ponderó este costo (la misma
   * `compra:{facturaId}:{índice}` del kardex), o `null` si el cambio fue
   * manual. Con el único parcial de arriba es la MARCA de idempotencia de la
   * ponderación: el renglón se escribe en la misma transacción que el costo,
   * así que "existe el renglón" y "ya se ponderó" son la misma verdad — es lo
   * que hace seguro reintentar una compra caída a mitad de camino.
   */
  @Column({ name: 'referencia_id', type: 'varchar', length: 200, nullable: true })
  referenciaId!: string | null;

  /**
   * `true` cuando este renglón NO es un cambio de costo sino solo la CONSTANCIA
   * de que esa compra ya se ponderó (la ponderación dio el mismo número que ya
   * estaba: mismo proveedor, misma lista de precios).
   *
   * Existe porque la marca tiene que escribirse igual. Sin ella, la reentrega
   * tardía de esa compra —el evento quedó pendiente porque otra línea de la
   * misma factura falló, y en el medio otra compra movió el costo— vuelve a
   * ponderar con el saldo previo de una época y el costo de otra, y hace
   * retroceder el costo al precio viejo (revisión adversaria del 25-08).
   *
   * Lo lee quien muestre el historial: un renglón `sin_cambio` no se le enseña
   * al comerciante como "acá se movió el costo", porque no se movió.
   */
  @Column({ name: 'sin_cambio', type: 'boolean', default: false })
  sinCambio!: boolean;
}
