import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * La misma mercadería con más de un código de barras.
 *
 * En el almacén convive el envase viejo con el nuevo, el importado con el
 * nacional, y la promo del proveedor con la unidad suelta. Cada uno trae SU
 * código. Con un solo código por ficha, la pistola no encontraba el segundo y
 * el cajero daba de alta el producto otra vez: dos fichas para la misma
 * mercadería y el stock partido en dos, sin que ninguna diga la verdad.
 */
export class CodigosAlternativosDelProducto1784880000000 implements MigrationInterface {
  name = 'CodigosAlternativosDelProducto1784880000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "catalogo_producto_codigos" (
        "id" uuid PRIMARY KEY,
        "tenant_id" uuid NOT NULL,
        "producto_id" uuid NOT NULL,
        "codigo" varchar(100) NOT NULL
      )
    `);
    // Único por tenant, igual que el código principal: si dos productos
    // comparten un código, la pistola deja de servir para los dos.
    await queryRunner.query(
      `CREATE UNIQUE INDEX IF NOT EXISTS "UQ_catalogo_codigo_alternativo"
         ON "catalogo_producto_codigos" ("tenant_id", "codigo")`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_catalogo_codigo_producto"
         ON "catalogo_producto_codigos" ("producto_id")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS "catalogo_producto_codigos"`);
  }
}
