import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Las categorías de caja: para qué se usa cada cuenta de dinero (Mostrador,
 * Caja chica, Reserva, o lo que el negocio invente). Las predefinidas NO se
 * siembran acá: las migraciones no saben de tenants — las siembra
 * `ListarCategoriasUseCase` la primera vez que cada negocio las pide.
 *
 * `categoria_id` en las cuentas es nullable a propósito: la categoría es
 * organización, no un requisito. Sin FK dura: la desvinculación al eliminar
 * la garantiza el repositorio en una transacción, y una FK cruzada entre
 * tablas multi-tenant complica los TRUNCATE de las suites.
 *
 * Va en 1785150000000 y no en 1785140000000 porque ese timestamp ya lo ocupa
 * `TerminalesPos`: dos migraciones con el mismo número dejan su orden relativo
 * al azar del cargador de archivos. Es idempotente (`IF NOT EXISTS`), así que
 * la base de desarrollo que ya la corrió con el número viejo no sufre.
 */
export class CategoriasDeCaja1785150000000 implements MigrationInterface {
  name = 'CategoriasDeCaja1785150000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE IF NOT EXISTS "tesoreria_categorias_caja" (
         "id" uuid PRIMARY KEY,
         "tenant_id" varchar(100) NOT NULL,
         "nombre" varchar(60) NOT NULL,
         "predefinida" boolean NOT NULL DEFAULT false
       )`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_categorias_caja_tenant" ON "tesoreria_categorias_caja" ("tenant_id")`,
    );
    await queryRunner.query(
      `ALTER TABLE "tesoreria_cajas" ADD COLUMN IF NOT EXISTS "categoria_id" uuid`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "tesoreria_cajas" DROP COLUMN IF EXISTS "categoria_id"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "tesoreria_categorias_caja"`);
  }
}
