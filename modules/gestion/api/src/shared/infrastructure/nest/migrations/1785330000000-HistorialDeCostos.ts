import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Cada cambio de costo, y de dónde salió.
 *
 * Mientras el único modo de cambiar el costo era que alguien lo tipeara, no
 * hacía falta anotar nada: el que lo cambió sabía que lo cambió. Desde que la
 * factura del proveedor lo recalcula sola por promedio ponderado, el costo se
 * mueve sin que nadie lo toque.
 *
 * Un número que se mueve solo y no deja rastro es exactamente lo que hace que
 * el dueño deje de creerle al sistema: abre la ficha, ve un costo distinto al
 * que cargó, y no tiene forma de saber si se equivocó él, si lo cambió un
 * compañero o si fue la factura del martes.
 *
 * `origen` es lo que hace útil el rastro. `costo_anterior` es nullable porque
 * la primera vez no hay anterior.
 *
 * Append-only, igual que `catalogo_historial_precios` y que el kardex.
 */
export class HistorialDeCostos1785330000000 implements MigrationInterface {
  name = 'HistorialDeCostos1785330000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE IF NOT EXISTS "catalogo_historial_costos" (
         "id" uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
         "tenant_id" uuid NOT NULL,
         "producto_id" uuid NOT NULL,
         "costo_anterior" integer NULL,
         "costo_nuevo" integer NOT NULL,
         "origen" varchar(20) NOT NULL,
         "fecha" timestamptz NOT NULL
       )`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_catalogo_historial_costos_producto"
         ON "catalogo_historial_costos" ("tenant_id", "producto_id")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_catalogo_historial_costos_producto"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "catalogo_historial_costos"`);
  }
}
