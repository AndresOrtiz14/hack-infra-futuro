import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * LA FACTURA DEL PROVEEDOR ENTRA DESDE SU XML.
 *
 * Cuatro columnas, todas con valor por defecto, y ninguna toca lo que ya está
 * cargado: una compra de antes queda exactamente igual.
 *
 * 1. `compras_facturas.desde_xml`: la compra entró desde el XML. Entonces sus
 *    totales son los que el proveedor declaró al SII y no se derivan de los
 *    renglones, que podrían diferir en un peso por el redondeo del IVA.
 * 2. `compras_facturas.otros_impuestos`: lo que la factura cobra aparte del
 *    neto y el IVA, como el impuesto a las bebidas. Sin esto el total no
 *    cuadraba con lo que se le debe al proveedor.
 * 3. `compras_facturas_lineas.impuesto_adicional`: la parte de ese impuesto
 *    que es costo del renglón. Es lo que hace que el costo de una cerveza
 *    incluya el impuesto que la botillería no recupera.
 * 4. `compras_emparejamientos.en_bultos`: si el producto venía en cajas la
 *    última vez, para proponerlo igual en la factura siguiente. Admite vacío:
 *    lo aprendido antes no sabe, y "no sé" no es lo mismo que "no".
 */
export class LaFacturaEntraDesdeElXml1785720000000 implements MigrationInterface {
  name = 'LaFacturaEntraDesdeElXml1785720000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "compras_facturas" ADD COLUMN IF NOT EXISTS "desde_xml" boolean NOT NULL DEFAULT false`,
    );
    await queryRunner.query(
      `ALTER TABLE "compras_facturas" ADD COLUMN IF NOT EXISTS "otros_impuestos" integer NOT NULL DEFAULT 0`,
    );
    await queryRunner.query(
      `ALTER TABLE "compras_facturas_lineas" ADD COLUMN IF NOT EXISTS "impuesto_adicional" integer NOT NULL DEFAULT 0`,
    );
    await queryRunner.query(
      `ALTER TABLE "compras_emparejamientos" ADD COLUMN IF NOT EXISTS "en_bultos" boolean`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "compras_emparejamientos" DROP COLUMN IF EXISTS "en_bultos"`);
    await queryRunner.query(
      `ALTER TABLE "compras_facturas_lineas" DROP COLUMN IF EXISTS "impuesto_adicional"`,
    );
    await queryRunner.query(`ALTER TABLE "compras_facturas" DROP COLUMN IF EXISTS "otros_impuestos"`);
    await queryRunner.query(`ALTER TABLE "compras_facturas" DROP COLUMN IF EXISTS "desde_xml"`);
  }
}
