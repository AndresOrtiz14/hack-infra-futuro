import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * EL AVISO DEL COBRO ANUAL (suscripciones), desde el 11-10-2026.
 *
 * `aviso_renovacion_para` guarda la fecha del cobro anual que ya se le avisó
 * al dueño ("en siete días te cobramos el año"), para que el aviso salga una
 * vez por cobro aunque la sincronización diaria vuelva a leer la misma fecha.
 *
 * Solo agrega una columna que admite vacío: no lee ni cambia ninguna fila
 * existente, así que no puede abortar contra los datos de producción.
 */
export class ElAvisoDelCobroAnual1785750000000 implements MigrationInterface {
  name = 'ElAvisoDelCobroAnual1785750000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "suscripciones_suscripciones" ADD COLUMN "aviso_renovacion_para" TIMESTAMP WITH TIME ZONE`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "suscripciones_suscripciones" DROP COLUMN "aviso_renovacion_para"`);
  }
}
