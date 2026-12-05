import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * La caja principal: la del uso diario, la que el punto de venta elige sola
 * para acreditar los cobros. Nace en `false` para todas las existentes; el
 * dueño la marca desde la pantalla de Caja (con su clave).
 */
export class CuentaPrincipal1785130000000 implements MigrationInterface {
  name = 'CuentaPrincipal1785130000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "tesoreria_cajas"
         ADD COLUMN IF NOT EXISTS "es_principal" boolean NOT NULL DEFAULT false`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "tesoreria_cajas" DROP COLUMN IF EXISTS "es_principal"`,
    );
  }
}
