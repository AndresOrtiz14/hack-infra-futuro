import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * LA FRANJA DE ALCOHOL POR DÍA DE LA SEMANA (19-10-2026). Muchas comunas dan
 * otro horario el fin de semana. Los días que no tienen la suya usan la franja
 * general de siempre (`alcohol_desde` y `alcohol_hasta`), así que todo negocio
 * que ya existe sigue igual. Solo agrega una columna que admite vacío.
 */
export class ElAlcoholPorDiaDeLaSemana1785910200000 implements MigrationInterface {
  name = 'ElAlcoholPorDiaDeLaSemana1785910200000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "tenancy_configuraciones" ADD COLUMN "alcohol_por_dia" jsonb`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "tenancy_configuraciones" DROP COLUMN "alcohol_por_dia"`);
  }
}
