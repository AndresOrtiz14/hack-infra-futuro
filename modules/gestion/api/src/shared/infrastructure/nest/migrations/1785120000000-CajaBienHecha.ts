import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * La caja bien hecha: lo que el cierre necesita para que el cuadre lo calcule
 * el SERVIDOR y no el navegador.
 *
 * `saldo_al_abrir`: la foto del saldo al abrir. Antes el saldo inicial se
 * reconstruía restando movimientos hacia atrás, en el front. Nace `null` para
 * los cierres viejos y para ellos se sigue reconstruyendo.
 *
 * `cerrado_en`: cuándo se cerró de verdad (la columna `fecha` es la APERTURA).
 *
 * `billetaje`: el conteo corte por corte del cajón, si el cajero contó así.
 *
 * `usuario_cierre_id`: quién cerró. `usuario_id` pasa a ser solo quién abrió;
 * antes el que cerraba pisaba al que había abierto.
 */
export class CajaBienHecha1785120000000 implements MigrationInterface {
  name = 'CajaBienHecha1785120000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "tesoreria_cierres_caja"
         ADD COLUMN IF NOT EXISTS "saldo_al_abrir" integer,
         ADD COLUMN IF NOT EXISTS "cerrado_en" timestamptz,
         ADD COLUMN IF NOT EXISTS "billetaje" jsonb,
         ADD COLUMN IF NOT EXISTS "usuario_cierre_id" uuid`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "tesoreria_cierres_caja"
         DROP COLUMN IF EXISTS "saldo_al_abrir",
         DROP COLUMN IF EXISTS "cerrado_en",
         DROP COLUMN IF EXISTS "billetaje",
         DROP COLUMN IF EXISTS "usuario_cierre_id"`,
    );
  }
}
