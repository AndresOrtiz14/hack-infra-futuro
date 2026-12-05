import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * LA LATA, EL SIX-PACK Y LA CAJA EN UN SOLO PRODUCTO, Y EL SKU.
 *
 * 1. `catalogo_producto_presentaciones`: la lista de presentaciones de cada
 *    producto (ver `domain/presentaciones.ts`). Reemplaza a los tres mecanismos
 *    de un solo tamaño (bulto de compra, pack de venta, segunda unidad).
 * 2. `catalogo_producto_codigos.presentacion_id`: los códigos de barras de las
 *    presentaciones viven en la misma tabla que los alternativos, así el mismo
 *    índice único impide que la caja de uno y otro producto compartan código.
 * 3. `catalogo_productos.sku`: el código propio del negocio, opcional y único
 *    por negocio. La columna es nueva, así que el índice no puede chocar con
 *    datos que ya existan.
 * 4. Lo que ya estaba cargado pasa a presentaciones, con la misma regla que
 *    `presentacionesDesdeCamposViejos`: el bulto (para comprar), el pack (para
 *    vender) y la segunda unidad (para vender), cada uno marcado con su origen
 *    para que las rutas viejas sigan escribiendo el mismo.
 *
 * LAS COLUMNAS VIEJAS NO SE BORRAN: quedan como espejo de las presentaciones
 * (el código las reescribe al guardar) y se sacan en otro despliegue.
 */
export class LasPresentacionesDelProducto1786200000000 implements MigrationInterface {
  name = 'LasPresentacionesDelProducto1786200000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "catalogo_producto_presentaciones" (
        "id" uuid PRIMARY KEY,
        "tenant_id" uuid NOT NULL,
        "producto_id" uuid NOT NULL,
        "nombre" varchar(60) NOT NULL,
        "equivalencia" numeric(12,4) NOT NULL,
        "precio" integer NULL,
        "para_vender" boolean NOT NULL DEFAULT true,
        "para_comprar" boolean NOT NULL DEFAULT false,
        "origen" varchar(12) NULL,
        "orden" integer NOT NULL DEFAULT 0
      )`);
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_catalogo_presentacion_producto"
         ON "catalogo_producto_presentaciones" ("producto_id")`,
    );
    await queryRunner.query(
      `ALTER TABLE "catalogo_producto_codigos" ADD COLUMN IF NOT EXISTS "presentacion_id" uuid NULL`,
    );
    await queryRunner.query(`ALTER TABLE "catalogo_productos" ADD COLUMN IF NOT EXISTS "sku" varchar(40) NULL`);
    await queryRunner.query(
      `CREATE UNIQUE INDEX IF NOT EXISTS "UQ_catalogo_productos_sku"
         ON "catalogo_productos" ("tenant_id", "sku") WHERE "sku" IS NOT NULL`,
    );

    // "24.000" → "24" y "12.500" → "12,5": así lo lee el comerciante.
    const numero = (columna: string) => `replace(trim_scale(${columna})::text, '.', ',')`;
    // Un nombre que ya usa otra presentación del mismo producto se distingue,
    // para que la ficha no rechace la lista la primera vez que se guarde. Se
    // compara sin importar mayúsculas (como la ficha) y contra TODO lo que ya
    // está, también lo que agregó esta misma migración: el bulto "Pack de 6",
    // el pack de 6 y una segunda unidad "pack de 6" quedaban en "Pack de 6
    // (venta)" y "pack de 6 (venta)", y la ficha respondía 409 al guardarse
    // (revisión del 24-10). Antes de un renglón hay a lo más otros dos, así que
    // con tres nombres posibles siempre queda uno libre.
    const ocupado = (candidato: string) => `EXISTS (
        SELECT 1 FROM "catalogo_producto_presentaciones" x
         WHERE x."producto_id" = p."id" AND lower(x."nombre") = lower(${candidato}))`;
    const sinRepetir = (nombre: string) => {
      const venta = `(left(${nombre}, 51) || ' (venta)')`;
      const venta2 = `(left(${nombre}, 49) || ' (venta 2)')`;
      return `CASE WHEN NOT ${ocupado(nombre)} THEN ${nombre}
                   WHEN NOT ${ocupado(venta)} THEN ${venta}
                   ELSE ${venta2} END`;
    };

    await queryRunner.query(`
      INSERT INTO "catalogo_producto_presentaciones"
        ("id", "tenant_id", "producto_id", "nombre", "equivalencia", "precio", "para_vender", "para_comprar", "origen", "orden")
      SELECT gen_random_uuid(), p."tenant_id", p."id",
             left(COALESCE(NULLIF(trim(p."presentacion"), ''), 'Bulto de ' || ${numero('p."unidades_por_bulto"')}), 60),
             p."unidades_por_bulto", NULL, false, true, 'bulto', 0
        FROM "catalogo_productos" p
       WHERE p."unidades_por_bulto" > 0
         AND NOT EXISTS (SELECT 1 FROM "catalogo_producto_presentaciones" x
                          WHERE x."producto_id" = p."id" AND x."origen" = 'bulto')`);
    await queryRunner.query(`
      INSERT INTO "catalogo_producto_presentaciones"
        ("id", "tenant_id", "producto_id", "nombre", "equivalencia", "precio", "para_vender", "para_comprar", "origen", "orden")
      SELECT gen_random_uuid(), p."tenant_id", p."id",
             ${sinRepetir(`('Pack de ' || ${numero('p."unidades_por_pack"')})`)},
             p."unidades_por_pack", p."precio_pack", true, false, 'pack', 1
        FROM "catalogo_productos" p
       WHERE p."unidades_por_pack" > 0 AND p."precio_pack" IS NOT NULL
         AND NOT EXISTS (SELECT 1 FROM "catalogo_producto_presentaciones" x
                          WHERE x."producto_id" = p."id" AND x."origen" = 'pack')`);
    await queryRunner.query(`
      INSERT INTO "catalogo_producto_presentaciones"
        ("id", "tenant_id", "producto_id", "nombre", "equivalencia", "precio", "para_vender", "para_comprar", "origen", "orden")
      SELECT gen_random_uuid(), p."tenant_id", p."id",
             ${sinRepetir('trim(p."unidad_alternativa")')},
             round(p."equivalencia_unidad_alternativa", 4), p."precio_unidad_alternativa", true, false, 'alternativa', 2
        FROM "catalogo_productos" p
       WHERE trim(COALESCE(p."unidad_alternativa", '')) <> ''
         AND p."precio_unidad_alternativa" IS NOT NULL
         AND p."equivalencia_unidad_alternativa" > 0
         AND NOT EXISTS (SELECT 1 FROM "catalogo_producto_presentaciones" x
                          WHERE x."producto_id" = p."id" AND x."origen" = 'alternativa')`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // Las columnas viejas quedaron al día (el código las escribe al guardar),
    // así que volver atrás no pierde el bulto, el pack ni la segunda unidad. Lo
    // que sí se pierde son las presentaciones nuevas y sus códigos, que antes
    // de esto no tenían dónde vivir.
    await queryRunner.query(`DELETE FROM "catalogo_producto_codigos" WHERE "presentacion_id" IS NOT NULL`);
    await queryRunner.query(`ALTER TABLE "catalogo_producto_codigos" DROP COLUMN IF EXISTS "presentacion_id"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "catalogo_producto_presentaciones"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "UQ_catalogo_productos_sku"`);
    await queryRunner.query(`ALTER TABLE "catalogo_productos" DROP COLUMN IF EXISTS "sku"`);
  }
}
