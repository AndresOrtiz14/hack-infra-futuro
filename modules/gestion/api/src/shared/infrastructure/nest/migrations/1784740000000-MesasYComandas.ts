import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * La base del restaurant: las mesas del salón y la comanda de cada una.
 *
 * LA COMANDA NO ES UNA VENTA, y por eso es tabla propia y no un comprobante en
 * borrador. Una comanda vive abierta mientras la mesa come —se le agregan platos
 * durante una hora— y recién al cerrar se convierte en venta. Meterla en
 * `comprobantes_venta` haría que "borrador" signifique dos cosas distintas, y el
 * punto de venta ya depende de que un borrador sea una venta a medio cobrar.
 *
 * Las LÍNEAS son propias y no las de venta porque llevan algo que una línea de
 * venta no tiene: la nota para la cocina ("sin cebolla", "el bife a punto"), que
 * es la mitad del oficio.
 */
export class MesasYComandas1784740000000 implements MigrationInterface {
  name = 'MesasYComandas1784740000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "restaurant_mesas" (
        "id" uuid PRIMARY KEY,
        "tenant_id" varchar(100) NOT NULL,
        "sucursal_id" uuid NOT NULL,
        "nombre" varchar(40) NOT NULL,
        "sector" varchar(40),
        "capacidad" integer,
        "activa" boolean NOT NULL DEFAULT true
      )
    `);
    // El nombre de la mesa es único POR LOCAL: dos locales pueden tener su
    // "mesa 1", y dentro de uno no puede haber dos.
    await queryRunner.query(
      `CREATE UNIQUE INDEX IF NOT EXISTS "UQ_restaurant_mesas_nombre"
         ON "restaurant_mesas" ("tenant_id", "sucursal_id", "nombre")`,
    );

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "restaurant_comandas" (
        "id" uuid PRIMARY KEY,
        "tenant_id" varchar(100) NOT NULL,
        "sucursal_id" uuid NOT NULL,
        "mesa_id" uuid NOT NULL REFERENCES "restaurant_mesas"("id"),
        "estado" varchar(15) NOT NULL,
        "mozo_id" uuid,
        "abierta_en" timestamptz NOT NULL DEFAULT now(),
        "cerrada_en" timestamptz,
        "documento_id" uuid
      )
    `);
    // Una mesa no puede tener dos comandas abiertas: sería cobrarle dos veces a
    // la misma gente. El índice parcial lo garantiza en la base, no en el código.
    await queryRunner.query(
      `CREATE UNIQUE INDEX IF NOT EXISTS "UQ_restaurant_comanda_abierta"
         ON "restaurant_comandas" ("mesa_id") WHERE "estado" = 'abierta'`,
    );

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "restaurant_comandas_lineas" (
        "id" uuid PRIMARY KEY,
        "comanda_id" uuid NOT NULL REFERENCES "restaurant_comandas"("id") ON DELETE CASCADE,
        "producto_id" uuid,
        "descripcion" varchar(200) NOT NULL,
        "cantidad" numeric(14,3) NOT NULL,
        "precio_unitario" integer NOT NULL,
        "nota" text
      )
    `);
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_restaurant_lineas_comanda"
         ON "restaurant_comandas_lineas" ("comanda_id")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS "restaurant_comandas_lineas"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "restaurant_comandas"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "restaurant_mesas"`);
  }
}
