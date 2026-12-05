import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * La categoría del producto: "Cervezas", "Whisky", "Confites", "Cigarros".
 *
 * Es lo que le da forma a la góndola y al informe: cuánto vendí de cerveza este
 * mes, qué parte del catálogo es alcohol, qué mostrar cuando el cajero toca
 * "Vinos". Llegó con la migración de una botillería (16-ago): 5.000 productos
 * en 26 categorías que el sistema viejo sí tenía y acá no había dónde poner.
 *
 * Texto libre, como la marca, y por la misma razón: cada negocio nombra sus
 * pasillos como los conoce.
 */
export class CategoriaDelProducto1785260000000 implements MigrationInterface {
  name = 'CategoriaDelProducto1785260000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "catalogo_productos" ADD COLUMN IF NOT EXISTS "categoria" varchar(60)`,
    );
    // Los informes y el filtro del POS agrupan por categoría dentro del tenant.
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_productos_categoria"
         ON "catalogo_productos" ("tenant_id", "categoria")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_productos_categoria"`);
    await queryRunner.query(`ALTER TABLE "catalogo_productos" DROP COLUMN IF EXISTS "categoria"`);
  }
}
