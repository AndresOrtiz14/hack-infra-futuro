import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * "Llevando 3, $1.000".
 *
 * Es con lo que el almacén de barrio le compite al minimarket. Hasta acá la
 * única forma era que el cajero tipeara el descuento a mano en cada venta: o se
 * olvidaba, y el cliente pagaba de más, o se equivocaba de monto y el negocio
 * regalaba plata sin que apareciera en ningún reporte.
 */
export class Promociones1784900000000 implements MigrationInterface {
  name = 'Promociones1784900000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "catalogo_promociones" (
        "id" uuid PRIMARY KEY,
        "tenant_id" uuid NOT NULL,
        "producto_id" uuid NOT NULL,
        "nombre" varchar(100) NOT NULL,
        "tipo" varchar(12) NOT NULL,
        "cantidad" integer,
        "precio" integer,
        "porcentaje" integer,
        "desde" date,
        "hasta" date,
        "activa" boolean NOT NULL DEFAULT true
      )
    `);
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_promociones_producto"
         ON "catalogo_promociones" ("tenant_id", "producto_id")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS "catalogo_promociones"`);
  }
}
