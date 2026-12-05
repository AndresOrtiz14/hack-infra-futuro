import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * La línea de la factura del proveedor puede venir en bultos.
 *
 * La factura viene en cajas y en sacos casi siempre: "2 sacos de harina",
 * "3 cajas de 12". El stock se lleva en la unidad de venta, así que alguien
 * tiene que hacer la cuenta, y por este camino no la hacía nadie: el motor de
 * conversión existía y la carga manual de mercadería lo usaba, pero el
 * ingreso por factura nunca le pasaba la marca. La misma mercadería entraba
 * distinto según por dónde se cargara — por la carga manual 50, por la
 * factura 2 — y nada avisaba.
 *
 * FALSE por defecto: todo lo ya cargado se declaró en unidades de venta, así
 * que el historial no cambia de significado.
 */
export class RecibirLaFacturaEnBultos1785290000000 implements MigrationInterface {
  name = 'RecibirLaFacturaEnBultos1785290000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "compras_facturas_lineas"
         ADD COLUMN IF NOT EXISTS "en_bultos" boolean NOT NULL DEFAULT false`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "compras_facturas_lineas" DROP COLUMN IF EXISTS "en_bultos"`,
    );
  }
}
