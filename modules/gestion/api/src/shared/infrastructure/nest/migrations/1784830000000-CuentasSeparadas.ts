import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * CUENTAS SEPARADAS: cada plato sabe en qué venta salió.
 *
 * Es todo el modelo de datos nuevo. Lo que le falta cobrar a una mesa pasa a
 * ser, simplemente, los platos que todavía no salieron en ninguna venta.
 *
 * POR QUÉ ASÍ Y NO CON UNA TABLA DE "CUENTAS": porque en Chile la razón real
 * por la que una mesa pide cuentas separadas no es la aritmética, es el
 * DOCUMENTO — uno viene por trabajo y necesita factura a nombre de su empresa
 * mientras los otros tres quieren boleta. Y N documentos son N ventas, porque
 * la base ya garantiza un DTE por venta. Marcar el plato alcanza para eso, sin
 * tabla nueva, sin estado nuevo y sin migrar nada del local que ya opera.
 *
 * Nace en `null` para todo lo existente, que es lo correcto: una comanda vieja
 * ya facturada tiene su `documento_id` en la cabecera, y las abiertas no
 * cobraron nada todavía.
 */
export class CuentasSeparadas1784830000000 implements MigrationInterface {
  name = 'CuentasSeparadas1784830000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "restaurant_comandas_lineas"
         ADD COLUMN IF NOT EXISTS "venta_id" uuid`,
    );
    // Lo que se consulta es "qué le falta cobrar a esta mesa", o sea las líneas
    // de una comanda con `venta_id` en null.
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_restaurant_lineas_pendientes"
         ON "restaurant_comandas_lineas" ("comanda_id") WHERE "venta_id" IS NULL`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_restaurant_lineas_pendientes"`);
    await queryRunner.query(
      `ALTER TABLE "restaurant_comandas_lineas" DROP COLUMN IF EXISTS "venta_id"`,
    );
  }
}
