import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * EL NEGOCIO ELIGE A QUÉ HORA TERMINA SU DÍA (tenancy), desde el 24-10-2026.
 *
 * 'HH:MM' en hora de Chile. Con las 05:00, la noche del viernes de una
 * botillería que cierra a las 2 deja de salir partida en dos días en el
 * Resumen, Reportes, el Excel y Mis ventas. Los negocios que ya existen
 * arrancan a las 00:00, que es exactamente lo que veían hasta hoy.
 *
 * Solo agrega una columna con valor por defecto: no puede chocar con datos.
 */
export class ElNegocioEligeCuandoTerminaSuDia1786700000000 implements MigrationInterface {
  name = 'ElNegocioEligeCuandoTerminaSuDia1786700000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "tenancy_configuraciones" ADD COLUMN IF NOT EXISTS "hora_fin_del_dia" varchar(5) NOT NULL DEFAULT '00:00'`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "tenancy_configuraciones" DROP COLUMN IF EXISTS "hora_fin_del_dia"`);
  }
}
