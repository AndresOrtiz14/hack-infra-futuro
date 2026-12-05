import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Cada gasto pasa a ser de un local, o General del negocio.
 *
 * Hasta ahora el gasto no sabía de qué local era: "Gastos del mes" sumaba los
 * de todos los locales en cualquiera de ellos. La columna admite vacío a
 * propósito: vacío es un gasto General (el contador, la patente), que no es de
 * ningún local y no se reparte entre ellos.
 *
 * Rellena los que ya existen por orden de confianza, cada paso solo sobre los
 * que siguen vacíos:
 *
 *  1. El local del movimiento de caja que dejó el gasto (`gasto:{id}`): es
 *     donde de verdad salió la plata.
 *  2. Si se pagó con la caja de un local, ese local.
 *  3. Si el negocio tiene un solo local, ese: no hay otro donde pueda haber
 *     pasado.
 *  4. Lo que queda, General.
 *
 * La comisión de la máquina de tarjetas (categoría "Comisiones de tarjeta")
 * queda General: la cobra el banco al negocio, no a un mostrador.
 *
 * Toca solo filas con `sucursal_id IS NULL`. Al 18-10-2026 producción tiene 0
 * gastos: no cambia nada.
 */
export class CadaGastoEsDeUnLocal1785800100000 implements MigrationInterface {
  name = 'CadaGastoEsDeUnLocal1785800100000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "compras_gastos" ADD COLUMN IF NOT EXISTS "sucursal_id" uuid`);

    const noEsComision = `NOT EXISTS (
        SELECT 1 FROM "compras_categorias_gasto" cat
         WHERE cat."id" = g."categoria_id" AND lower(trim(cat."nombre")) = 'comisiones de tarjeta'
      )`;

    // 1. Donde salió la plata.
    await queryRunner.query(`
      UPDATE "compras_gastos" g
         SET "sucursal_id" = mc."sucursal_id"
        FROM "tesoreria_movimientos_caja" mc
       WHERE g."sucursal_id" IS NULL
         AND mc."tenant_id" = g."tenant_id"
         AND mc."referencia_id" = 'gasto:' || g."id"::text
         AND mc."sucursal_id" IS NOT NULL
         AND ${noEsComision}
    `);

    // 2. La caja de un local.
    await queryRunner.query(`
      UPDATE "compras_gastos" g
         SET "sucursal_id" = c."sucursal_id"
        FROM "tesoreria_cajas" c
       WHERE g."sucursal_id" IS NULL
         AND c."id" = g."cuenta_id"
         AND c."tenant_id" = g."tenant_id"
         AND c."tipo" = 'caja'
         AND c."sucursal_id" IS NOT NULL
         AND ${noEsComision}
    `);

    // 3. El negocio de un solo local.
    await queryRunner.query(`
      UPDATE "compras_gastos" g
         SET "sucursal_id" = s."id"
        FROM "tenancy_sucursales" s
       WHERE g."sucursal_id" IS NULL
         AND s."tenant_id" = g."tenant_id"
         AND (SELECT count(*) FROM "tenancy_sucursales" o WHERE o."tenant_id" = g."tenant_id") = 1
         AND ${noEsComision}
    `);

    // 4. Lo que queda vacío es General: no hay nada que hacer.

    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_compras_gastos_local_fecha" ON "compras_gastos" ("tenant_id", "sucursal_id", "fecha")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_compras_gastos_local_fecha"`);
    await queryRunner.query(`ALTER TABLE "compras_gastos" DROP COLUMN IF EXISTS "sucursal_id"`);
  }
}
