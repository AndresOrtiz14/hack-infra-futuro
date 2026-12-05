import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * La caja pasa a ser de un local; la cuenta bancaria sigue siendo del negocio.
 *
 * LA REGLA, y por qué es esa: nadie comparte un cajón de dinero entre dos
 * locales, y casi todos comparten la cuenta del banco. Entonces:
 *
 *  - `tipo = 'caja'` (efectivo) → pertenece a UN local. Su arqueo, su cierre y
 *    su saldo son de ese local.
 *  - `banco` y `billetera_digital` → `sucursal_id` en NULL, o sea del negocio.
 *    Se ven y se usan desde cualquier local.
 *
 * Así el dueño no tiene que declarar nada: el tipo de cuenta que ya elegía
 * alcanza para saber a quién pertenece.
 *
 * Los movimientos y los cierres llevan su propio `sucursal_id` en vez de mirar
 * el de la cuenta, porque una cuenta del negocio (el banco) recibe plata desde
 * los dos locales y el informe del día tiene que poder separarla.
 */
export class CajaPorSucursal1784640000000 implements MigrationInterface {
  name = 'CajaPorSucursal1784640000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    for (const tabla of ['tesoreria_cajas', 'tesoreria_movimientos_caja', 'tesoreria_cierres_caja']) {
      await queryRunner.query(`ALTER TABLE "${tabla}" ADD COLUMN IF NOT EXISTS "sucursal_id" uuid`);
    }

    // Todo el efectivo que ya existe es de la casa matriz: hasta ahora el
    // negocio tenía un solo local aunque no se llamara así.
    await queryRunner.query(`
      UPDATE "tesoreria_cajas" c
         SET "sucursal_id" = s."id"
        FROM "tenancy_sucursales" s
       WHERE s."tenant_id" = c."tenant_id"
         AND s."es_casa_matriz"
         AND c."tipo" = 'caja'
         AND c."sucursal_id" IS NULL
    `);

    // Los movimientos y los cierres heredan el local de su cuenta. Los de una
    // cuenta del negocio quedan en NULL, que es lo correcto: no se sabe (ni se
    // puede inventar) desde qué local se hicieron antes de esta migración.
    for (const tabla of ['tesoreria_movimientos_caja', 'tesoreria_cierres_caja']) {
      await queryRunner.query(`
        UPDATE "${tabla}" m
           SET "sucursal_id" = c."sucursal_id"
          FROM "tesoreria_cajas" c
         WHERE c."id" = m."cuenta_id"
           AND m."sucursal_id" IS NULL
      `);
    }

    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_tesoreria_cajas_sucursal" ON "tesoreria_cajas" ("tenant_id", "sucursal_id")`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_tesoreria_mov_caja_sucursal" ON "tesoreria_movimientos_caja" ("tenant_id", "sucursal_id")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_tesoreria_mov_caja_sucursal"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_tesoreria_cajas_sucursal"`);
    for (const tabla of ['tesoreria_cajas', 'tesoreria_movimientos_caja', 'tesoreria_cierres_caja']) {
      await queryRunner.query(`ALTER TABLE "${tabla}" DROP COLUMN IF EXISTS "sucursal_id"`);
    }
  }
}
