import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * La compra de la feria: con boleta o sin papel.
 *
 * `numero_documento` pasa a aceptar NULL porque una compra sin documento no
 * tiene folio, y guardar '' haría chocar la segunda compra del día del mismo
 * puesto contra el índice único (tenant, proveedor, folio). Con NULL, Postgres
 * las deja convivir, que es lo que pasa de verdad en la feria.
 *
 * Todo lo ya cargado queda como `factura`: es lo único que el sistema dejaba
 * registrar hasta hoy.
 */
export class CompraSinFactura1785040000000 implements MigrationInterface {
  name = 'CompraSinFactura1785040000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "compras_facturas"
         ADD COLUMN IF NOT EXISTS "tipo_documento" varchar(20) NOT NULL DEFAULT 'factura'`,
    );
    await queryRunner.query(
      `ALTER TABLE "compras_facturas" ALTER COLUMN "numero_documento" DROP NOT NULL`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // Las compras sin folio no tienen vuelta atrás: se borran antes de reponer
    // el NOT NULL, porque no hay número que inventarles.
    await queryRunner.query(
      `DELETE FROM "compras_facturas" WHERE "numero_documento" IS NULL`,
    );
    await queryRunner.query(
      `ALTER TABLE "compras_facturas" ALTER COLUMN "numero_documento" SET NOT NULL`,
    );
    await queryRunner.query(
      `ALTER TABLE "compras_facturas" DROP COLUMN IF EXISTS "tipo_documento"`,
    );
  }
}
