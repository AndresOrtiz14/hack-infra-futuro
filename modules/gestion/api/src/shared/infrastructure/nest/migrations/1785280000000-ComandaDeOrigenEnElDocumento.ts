import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Qué comanda del salón cobra este documento.
 *
 * Es el espejo exacto de `remito_origen_id`, y existe por el mismo motivo: que
 * la mercadería no se descuente dos veces.
 *
 * En el salón, los insumos de un plato bajan cuando el plato SALE DE LA COCINA,
 * que es cuando se consumieron de verdad. Al conectar la receta al mostrador
 * —donde no hay comanda y el plato sale al emitirse el documento— hacía falta
 * una forma de distinguir los dos caminos: sin ella, cobrar la mesa habría
 * vuelto a explotar la receta de cada plato y el restaurant habría pasado de
 * descontar de menos a descontar de más.
 *
 * NULL es la venta de mostrador, que es la mayoría: solo el cobro de una mesa
 * lo completa.
 */
export class ComandaDeOrigenEnElDocumento1785280000000 implements MigrationInterface {
  name = 'ComandaDeOrigenEnElDocumento1785280000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "comprobantes_venta"
         ADD COLUMN IF NOT EXISTS "comanda_origen_id" uuid NULL`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "comprobantes_venta" DROP COLUMN IF EXISTS "comanda_origen_id"`,
    );
  }
}
