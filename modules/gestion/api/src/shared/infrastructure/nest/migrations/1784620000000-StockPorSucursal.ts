import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * El stock deja de ser del negocio y pasa a ser de cada local.
 *
 * Es el cambio con más riesgo de toda la rearquitectura, porque toca el dato
 * que el comerciante mira todos los días. Lo que hace, en orden:
 *
 *  0. Le crea la casa matriz a cualquier tenant con stock que no la tenga.
 *  1. Agrega `sucursal_id` a las fichas de stock y a sus movimientos.
 *  2. **Asigna TODO lo que ya existe a la casa matriz.** Sin este paso, cada
 *     negocio abriría el sistema y vería sus existencias en cero, porque sus
 *     fichas no pertenecerían a ningún local.
 *  3. Recién entonces las pone NOT NULL: una ficha de stock siempre es de un
 *     local, y dejar la columna nullable habilitaría fichas huérfanas que nadie
 *     sabría a quién pertenecen.
 *  4. Cambia el índice único de `(tenant, producto)` a
 *     `(tenant, sucursal, producto)`. Esto es lo que permite que el MISMO
 *     producto tenga existencias distintas en cada local, que es todo el punto.
 *
 * El índice único de idempotencia de los movimientos (`tenant`, `referencia`)
 * NO se toca a propósito: la referencia identifica el documento que originó el
 * movimiento (`venta:{id}:{linea}`), que es único en todo el tenant. Meterle la
 * sucursal permitiría que la reentrega de un mismo evento se aplicara una vez
 * por local.
 */
export class StockPorSucursal1784620000000 implements MigrationInterface {
  name = 'StockPorSucursal1784620000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "inventario_stocks" ADD COLUMN IF NOT EXISTS "sucursal_id" uuid`,
    );
    await queryRunner.query(
      `ALTER TABLE "inventario_movimientos" ADD COLUMN IF NOT EXISTS "sucursal_id" uuid`,
    );

    // Si algún tenant tiene stock pero no tiene casa matriz, se le crea acá.
    // Pasa con datos que quedaron de antes de que las sucursales existieran, y
    // fallar por eso dejaría la app sin arrancar: crear el local que falta es
    // exactamente lo que hizo la migración de sucursales, aplicado a lo que se
    // le escapó.
    await queryRunner.query(`
      INSERT INTO "tenancy_sucursales" ("id", "tenant_id", "nombre", "es_casa_matriz", "activa")
      SELECT gen_random_uuid(), s."tenant_id", 'Casa matriz', true, true
        FROM (SELECT DISTINCT "tenant_id" FROM "inventario_stocks") s
       WHERE NOT EXISTS (
             SELECT 1 FROM "tenancy_sucursales" m
              WHERE m."tenant_id" = s."tenant_id" AND m."es_casa_matriz"
       )
    `);

    // Todo lo que ya existe queda en la casa matriz del tenant que lo creó.
    const asignarACasaMatriz = (tabla: string) => `
      UPDATE "${tabla}" t
         SET "sucursal_id" = s."id"
        FROM "tenancy_sucursales" s
       WHERE s."tenant_id" = t."tenant_id"
         AND s."es_casa_matriz"
         AND t."sucursal_id" IS NULL
    `;
    await queryRunner.query(asignarACasaMatriz('inventario_stocks'));
    await queryRunner.query(asignarACasaMatriz('inventario_movimientos'));

    // Después de crear las que faltaban no puede quedar ninguna huérfana. Si
    // queda, algo se rompió de una forma que no se previó: seguir dejaría
    // fichas de stock que no pertenecen a ningún local.
    const huerfanas = await queryRunner.query(
      `SELECT count(*)::int AS n FROM "inventario_stocks" WHERE "sucursal_id" IS NULL`,
    );
    if (huerfanas[0].n > 0) {
      throw new Error(
        `Hay ${huerfanas[0].n} fichas de stock sin local después de crear las casas matriz ` +
          'que faltaban. Revisar a mano antes de seguir.',
      );
    }

    await queryRunner.query(`ALTER TABLE "inventario_stocks" ALTER COLUMN "sucursal_id" SET NOT NULL`);
    await queryRunner.query(
      `ALTER TABLE "inventario_movimientos" ALTER COLUMN "sucursal_id" SET NOT NULL`,
    );

    // El mismo producto, existencias distintas por local.
    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_inventario_stocks_tenant_producto"`);
    await queryRunner.query(
      `DROP INDEX IF EXISTS "UQ_inventario_stocks_tenant_producto"`,
    );
    await queryRunner.query(`
      DO $$
      DECLARE nombre text;
      BEGIN
        -- El índice único original lo creó TypeORM con un nombre generado, así
        -- que se busca por su definición en vez de adivinarlo.
        SELECT indexname INTO nombre
          FROM pg_indexes
         WHERE tablename = 'inventario_stocks'
           AND indexdef LIKE '%UNIQUE%'
           AND indexdef LIKE '%tenant_id%'
           AND indexdef LIKE '%producto_id%'
           AND indexdef NOT LIKE '%sucursal_id%'
         LIMIT 1;
        IF nombre IS NOT NULL THEN
          EXECUTE format('DROP INDEX %I', nombre);
        END IF;
      END $$;
    `);
    await queryRunner.query(
      `CREATE UNIQUE INDEX IF NOT EXISTS "UQ_inventario_stocks_local_producto" ON "inventario_stocks" ("tenant_id", "sucursal_id", "producto_id")`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_inventario_movimientos_sucursal" ON "inventario_movimientos" ("tenant_id", "sucursal_id")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_inventario_movimientos_sucursal"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "UQ_inventario_stocks_local_producto"`);
    await queryRunner.query(
      `CREATE UNIQUE INDEX IF NOT EXISTS "UQ_inventario_stocks_tenant_producto" ON "inventario_stocks" ("tenant_id", "producto_id")`,
    );
    await queryRunner.query(`ALTER TABLE "inventario_movimientos" DROP COLUMN IF EXISTS "sucursal_id"`);
    await queryRunner.query(`ALTER TABLE "inventario_stocks" DROP COLUMN IF EXISTS "sucursal_id"`);
  }
}
