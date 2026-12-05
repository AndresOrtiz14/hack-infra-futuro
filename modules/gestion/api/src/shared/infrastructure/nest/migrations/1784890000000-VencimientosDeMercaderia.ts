import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Hasta cuándo dura lo que llegó.
 *
 * Es plata que el comercio tira todos los meses sin verla venir: el yogurt que
 * vence el jueves, el fiambre que se pasa el fin de semana. No había dónde
 * anotarlo, así que el único aviso era abrir la heladera y mirar.
 */
export class VencimientosDeMercaderia1784890000000 implements MigrationInterface {
  name = 'VencimientosDeMercaderia1784890000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "inventario_vencimientos" (
        "id" uuid PRIMARY KEY,
        "tenant_id" varchar(100) NOT NULL,
        "sucursal_id" uuid NOT NULL,
        "producto_id" uuid NOT NULL,
        "cantidad" numeric(14,3) NOT NULL,
        "fecha" date NOT NULL,
        "estado" varchar(15) NOT NULL DEFAULT 'vigente',
        "anotado_en" timestamptz NOT NULL DEFAULT now(),
        "cerrado_en" timestamptz
      )
    `);
    // La consulta de todos los días es "qué me vence pronto ACÁ": tenant, local
    // y los que siguen vigentes.
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_vencimientos_pendientes"
         ON "inventario_vencimientos" ("tenant_id", "sucursal_id", "estado")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS "inventario_vencimientos"`);
  }
}
