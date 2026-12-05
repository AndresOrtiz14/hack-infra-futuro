import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Cuándo sale la mercadería del depósito y cuándo se emite el documento.
 *
 * Son dos formas reales de trabajar y ninguna es "la correcta": la
 * distribuidora chica entrega y factura en el mismo acto, y la grande carga el
 * camión con guías y factura después en la oficina. Forzar una sola dejaba a la
 * mitad del rubro ajustando el stock a mano.
 *
 * Nace en `null`, que se lee como `al_entregar`: es lo que los negocios que ya
 * venían andando estaban haciendo sin saberlo.
 */
export class CircuitoDeDespacho1784980000000 implements MigrationInterface {
  name = 'CircuitoDeDespacho1784980000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "tenancy_configuraciones" ADD COLUMN IF NOT EXISTS "circuito_despacho" varchar(15)`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "tenancy_configuraciones" DROP COLUMN IF EXISTS "circuito_despacho"`,
    );
  }
}
