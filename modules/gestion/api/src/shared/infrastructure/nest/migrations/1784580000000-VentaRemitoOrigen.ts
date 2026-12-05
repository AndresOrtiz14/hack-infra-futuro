import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Qué guía de despacho factura cada venta.
 *
 * EL PROBLEMA: al emitir una guía, inventario descuenta el stock (la mercadería
 * salió del local). Para cobrarla había que rehacer la venta a mano en el punto
 * de venta, y esa venta descontaba el stock OTRA VEZ. El sistema terminaba
 * diciendo que había la mitad de lo que había, y el dueño reponía mercadería
 * que ya tenía.
 *
 * Con este dato, el handler de inventario reconoce la venta que factura una
 * guía y no vuelve a descontar: la salida ya quedó registrada con la guía.
 *
 * Nullable: la venta de mostrador no viene de ninguna guía, que es el caso
 * normal, y esas siguen descontando como siempre.
 */
export class VentaRemitoOrigen1784580000000 implements MigrationInterface {
  name = 'VentaRemitoOrigen1784580000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "comprobantes_venta" ADD COLUMN IF NOT EXISTS "remito_origen_id" uuid`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "comprobantes_venta" DROP COLUMN IF EXISTS "remito_origen_id"`,
    );
  }
}
