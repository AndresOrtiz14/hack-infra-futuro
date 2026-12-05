import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Cómo llama cada proveedor a cada producto tuyo.
 *
 * El proveedor factura "QUESO GAUDA LAMINADO X 1KG" y en el catálogo el
 * producto se llama "Queso". Emparejarlos es un trabajo manual que hasta ahora
 * se rehacía en CADA factura, sin ninguna memoria: veinte renglones, veinte
 * búsquedas en un catálogo de ochocientos productos, todas las semanas. Ahí es
 * donde se abandona el sistema y se vuelve al cuaderno.
 *
 * Peor todavía: emparejar mal es la otra forma de que la mercadería entre a la
 * ficha equivocada sin que nada avise, y ahí la receta descuenta de una ficha
 * que nadie repuso.
 *
 * ÚNICO POR NEGOCIO, PROVEEDOR Y TEXTO: el mismo artículo de la misma lista de
 * precios no puede apuntar a dos productos, porque entonces la propuesta sería
 * una moneda al aire.
 *
 * SIN CLAVE FORÁNEA al producto, igual que la línea de compra y que los códigos
 * alternativos: esto es una ayuda para escribir, no un dato contable, y no
 * tiene por qué impedir que alguien limpie su catálogo.
 */
export class MemoriaDelEmparejamiento1785320000000 implements MigrationInterface {
  name = 'MemoriaDelEmparejamiento1785320000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE IF NOT EXISTS "compras_emparejamientos" (
         "id" uuid PRIMARY KEY,
         "tenant_id" varchar(100) NOT NULL,
         "proveedor_id" uuid NOT NULL,
         "texto_normalizado" varchar(255) NOT NULL,
         "producto_id" uuid NOT NULL,
         "actualizado_el" timestamptz NOT NULL
       )`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX IF NOT EXISTS "IDX_compras_emparejamientos_unico"
         ON "compras_emparejamientos" ("tenant_id", "proveedor_id", "texto_normalizado")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_compras_emparejamientos_unico"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "compras_emparejamientos"`);
  }
}
