import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * La hoja de ruta del repartidor: qué pedidos lleva, en qué orden, y cómo le
 * fue en cada parada.
 *
 * Las PARADAS son tabla aparte y no un jsonb porque cada una tiene estado
 * propio que cambia en la calle, de a una, mientras el resto no se toca. Un
 * jsonb obligaría a reescribir la ruta entera para marcar una entrega, y dos
 * repartidores marcando a la vez se pisarían.
 */
export class RutasDeReparto1784730000000 implements MigrationInterface {
  name = 'RutasDeReparto1784730000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "despacho_rutas" (
        "id" uuid PRIMARY KEY,
        "tenant_id" varchar(100) NOT NULL,
        "sucursal_id" uuid NOT NULL,
        "nombre" varchar(120) NOT NULL,
        "fecha" date NOT NULL,
        "estado" varchar(15) NOT NULL,
        "repartidor_id" uuid,
        "fecha_creacion" timestamptz NOT NULL DEFAULT now()
      )
    `);
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "despacho_rutas_paradas" (
        "id" uuid PRIMARY KEY,
        "ruta_id" uuid NOT NULL REFERENCES "despacho_rutas"("id") ON DELETE CASCADE,
        "pedido_id" uuid NOT NULL,
        "orden" integer NOT NULL,
        "estado" varchar(15) NOT NULL,
        "notas" text
      )
    `);
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_despacho_rutas_dia"
         ON "despacho_rutas" ("tenant_id", "sucursal_id", "fecha")`,
    );
    // Un pedido no puede ir en dos rutas del mismo día: sería mandar dos
    // camiones a la misma puerta.
    await queryRunner.query(
      `CREATE UNIQUE INDEX IF NOT EXISTS "UQ_despacho_paradas_pedido"
         ON "despacho_rutas_paradas" ("pedido_id")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS "despacho_rutas_paradas"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "despacho_rutas"`);
  }
}
