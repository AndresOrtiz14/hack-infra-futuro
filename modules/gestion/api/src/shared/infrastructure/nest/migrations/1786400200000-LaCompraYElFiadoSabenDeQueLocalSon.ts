import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * LA COMPRA Y EL FIADO SABEN DE QUÉ LOCAL SON (24-10-2026).
 *
 * La factura de compra ya hacía entrar la mercadería al local de quien la
 * cargaba, pero no guardaba cuál era; y el fiado no decía en qué local se fió o
 * se cobró. Sin eso, Compras y la lista de deudores no se podían ver por local.
 *
 * LO DE ANTES: en el negocio que tiene (y tuvo) un solo local, todo lo anterior
 * es de ese local sin duda posible, y se anota así; si no, quien trabaja en ese
 * único local dejaría de ver sus facturas por pagar y sus deudores. En el que
 * tiene o tuvo varios, lo anterior queda sin local y se ve en "Todos los
 * locales", porque no hay cómo saber de cuál era.
 */
export class LaCompraYElFiadoSabenDeQueLocalSon1786400200000 implements MigrationInterface {
  name = 'LaCompraYElFiadoSabenDeQueLocalSon1786400200000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "compras_facturas" ADD COLUMN IF NOT EXISTS "sucursal_id" uuid NULL`);
    await queryRunner.query(
      `ALTER TABLE "tesoreria_movimientos_cta_cte" ADD COLUMN IF NOT EXISTS "sucursal_id" uuid NULL`,
    );
    await queryRunner.query(
      `UPDATE compras_facturas f
          SET sucursal_id = s.id
         FROM tenancy_sucursales s
        WHERE s.tenant_id = f.tenant_id
          AND f.sucursal_id IS NULL
          AND (SELECT count(*) FROM tenancy_sucursales x WHERE x.tenant_id = f.tenant_id) = 1`,
    );
    await queryRunner.query(
      `UPDATE tesoreria_movimientos_cta_cte m
          SET sucursal_id = s.id
         FROM tenancy_sucursales s
        WHERE s.tenant_id = m.tenant_id
          AND m.sucursal_id IS NULL
          AND (SELECT count(*) FROM tenancy_sucursales x WHERE x.tenant_id = m.tenant_id) = 1`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_compras_facturas_local" ON "compras_facturas" ("tenant_id", "sucursal_id")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_compras_facturas_local"`);
    await queryRunner.query(`ALTER TABLE "tesoreria_movimientos_cta_cte" DROP COLUMN IF EXISTS "sucursal_id"`);
    await queryRunner.query(`ALTER TABLE "compras_facturas" DROP COLUMN IF EXISTS "sucursal_id"`);
  }
}
