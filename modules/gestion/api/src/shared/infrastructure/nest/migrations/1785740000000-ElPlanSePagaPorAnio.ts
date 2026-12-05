import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * EL PLAN SE PAGA POR AÑO (suscripciones), desde el 11-10-2026.
 *
 * - `periodicidad`: si la suscripción cobra todos los meses o una vez al año.
 *   Todas las que existen hoy son mensuales, y eso dice el valor por omisión:
 *   ninguna fila cambia de significado.
 * - `mes_gratis_hasta`: hasta cuándo va el mes gratis con que parte el plan
 *   anual. Se da una sola vez por negocio, y por eso queda anotado en su fila.
 *
 * Solo agrega columnas (una con valor por omisión, otra que admite vacío) y una
 * regla sobre la nueva: no lee ni cambia ninguna fila existente, así que no
 * puede abortar contra los datos de producción.
 */
export class ElPlanSePagaPorAnio1785740000000 implements MigrationInterface {
  name = 'ElPlanSePagaPorAnio1785740000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "suscripciones_suscripciones" ` +
        `ADD COLUMN "periodicidad" character varying(10) NOT NULL DEFAULT 'mensual', ` +
        `ADD COLUMN "mes_gratis_hasta" TIMESTAMP WITH TIME ZONE`,
    );
    await queryRunner.query(
      `ALTER TABLE "suscripciones_suscripciones" ` +
        `ADD CONSTRAINT "CHK_suscripciones_periodicidad" CHECK ("periodicidad" IN ('mensual', 'anual'))`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "suscripciones_suscripciones" DROP CONSTRAINT "CHK_suscripciones_periodicidad"`,
    );
    await queryRunner.query(
      `ALTER TABLE "suscripciones_suscripciones" DROP COLUMN "mes_gratis_hasta", DROP COLUMN "periodicidad"`,
    );
  }
}
