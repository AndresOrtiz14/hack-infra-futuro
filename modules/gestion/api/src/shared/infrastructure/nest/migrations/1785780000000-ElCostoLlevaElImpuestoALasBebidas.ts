import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * EL COSTO LLEVA EL IMPUESTO A LAS BEBIDAS (ILA, fase 1, 18-10-2026).
 *
 * La botillería paga el ILA en la factura del proveedor y no lo recupera: es
 * costo. La compra que entraba desde el XML ya lo sumaba; la anotada a mano lo
 * perdía, y una botella de pisco de $10.000 neto quedaba costando $10.000 en
 * vez de $13.150. Para que la compra a mano lo sume, el producto tiene que
 * saber qué ILA paga, y la compra tiene que guardar de qué código fue.
 *
 * Tres columnas, todas NUEVAS y que ADMITEN VACÍO. No toca ni una fila:
 *
 * - `catalogo_productos.codigo_ila`: el código del SII que paga el producto
 *   ('24' licores, '25' vinos, '26' cervezas, '27' bebidas, '271' bebidas con
 *   mucha azúcar). Se guarda el código y no la tasa: la tasa la fija la ley, y
 *   si cambia se corrige una tabla del código en vez de dos mil productos.
 *   Vacío = no paga, que es como venía funcionando todo lo ya cargado.
 * - `compras_facturas_lineas.codigo_ila`: de qué código fue el impuesto que ya
 *   guardaba el renglón en `impuesto_adicional`. Vacío en lo anterior.
 * - `compras_facturas.ila_por_codigo`: cuánto se pagó por código y con qué
 *   tasa, que es lo que pide el libro de compras. Hasta ahora solo quedaba el
 *   total en `otros_impuestos`. Vacío en lo anterior.
 *
 * Volver atrás borra las tres columnas. Lo que se pierde es solo el detalle
 * por código: los montos siguen en `impuesto_adicional` y `otros_impuestos`,
 * que ya existían, así que ningún costo ni ningún total cambia.
 */
export class ElCostoLlevaElImpuestoALasBebidas1785780000000 implements MigrationInterface {
  name = 'ElCostoLlevaElImpuestoALasBebidas1785780000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "catalogo_productos" ADD COLUMN IF NOT EXISTS "codigo_ila" varchar(3)`,
    );
    await queryRunner.query(
      `ALTER TABLE "compras_facturas_lineas" ADD COLUMN IF NOT EXISTS "codigo_ila" varchar(3)`,
    );
    await queryRunner.query(
      `ALTER TABLE "compras_facturas" ADD COLUMN IF NOT EXISTS "ila_por_codigo" jsonb`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "compras_facturas" DROP COLUMN IF EXISTS "ila_por_codigo"`);
    await queryRunner.query(`ALTER TABLE "compras_facturas_lineas" DROP COLUMN IF EXISTS "codigo_ila"`);
    await queryRunner.query(`ALTER TABLE "catalogo_productos" DROP COLUMN IF EXISTS "codigo_ila"`);
  }
}
