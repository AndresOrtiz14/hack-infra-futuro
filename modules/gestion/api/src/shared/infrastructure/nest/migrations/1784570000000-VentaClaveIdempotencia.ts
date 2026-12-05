import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * La clave con la que el punto de venta identifica UN intento de cobro.
 *
 * EL PROBLEMA: `POST /ventas` crea una venta nueva en cada llamada. Si la
 * respuesta se pierde en el camino (wifi del local, 3G del celular, el cajero
 * que aprieta Cobrar de nuevo porque "no pasó nada"), el segundo intento crea
 * una SEGUNDA venta con los mismos productos. El cliente se va con un ticket y
 * el negocio queda con dos ventas, dos descuentos de stock y el doble de plata
 * declarada.
 *
 * La clave la genera el punto de venta y la mantiene mientras dure ese intento:
 * dos llamadas con la misma clave son el mismo cobro, y el servidor devuelve la
 * venta que ya creó en vez de crear otra.
 *
 * El índice es PARCIAL porque la columna es nullable: las ventas que se crean
 * desde otros lados (importaciones, la API directa) no llevan clave y no deben
 * competir entre sí. Sin el índice, esto seguiría siendo leer-y-después-escribir
 * con una ventana en el medio; con él, el segundo intento choca contra la base
 * y el caso de uso devuelve la venta original.
 */
export class VentaClaveIdempotencia1784570000000 implements MigrationInterface {
  name = 'VentaClaveIdempotencia1784570000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "comprobantes_venta" ADD COLUMN IF NOT EXISTS "clave_idempotencia" character varying(100)`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX IF NOT EXISTS "UQ_comprobantes_venta_tenant_clave" ON "comprobantes_venta" ("tenant_id", "clave_idempotencia") WHERE "clave_idempotencia" IS NOT NULL`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX IF EXISTS "UQ_comprobantes_venta_tenant_clave"`);
    await queryRunner.query(
      `ALTER TABLE "comprobantes_venta" DROP COLUMN IF EXISTS "clave_idempotencia"`,
    );
  }
}
