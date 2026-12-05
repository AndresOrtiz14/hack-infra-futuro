import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Lo que el negocio contestó al registrarse.
 *
 * Desde el 24-10-2026 el que se registra contesta preguntas de Sí o No sobre lo
 * que hace (si fía, si emite con HiGestio, si toma encargos), y eso enciende
 * sus módulos. Se guarda para que subir de plan encienda lo que dijo que
 * necesitaba, y para que el Resumen le recuerde la emisión al que dijo que
 * emite. Nace NULL: los negocios de antes no contestaron nada, y siguen como
 * estaban.
 */
export class LasRespuestasDelAlta1786600000000 implements MigrationInterface {
  name = 'LasRespuestasDelAlta1786600000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "tenancy_configuraciones" ADD COLUMN IF NOT EXISTS "respuestas_del_alta" jsonb NULL`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "tenancy_configuraciones" DROP COLUMN IF EXISTS "respuestas_del_alta"`);
  }
}
