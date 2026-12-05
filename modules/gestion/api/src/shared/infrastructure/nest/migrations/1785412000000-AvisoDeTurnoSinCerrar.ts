import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * LA MARCA DE "YA SE AVISO" DEL TURNO SIN CERRAR (P5).
 *
 * El recordatorio "la caja sigue abierta" decidia "una vez por turno" con un
 * `Set` en memoria del proceso: cada reinicio del servidor habilitaba otro
 * aviso, y con dos replicas las dos avisarian a la vez. El aviso repetido es
 * la forma mas rapida de que el dueño deje de mirar la campana — y entonces
 * el aviso que si importa pasa desapercibido.
 *
 * `aviso_sin_cerrar_en` mueve esa decision a los DATOS: el cron reclama el
 * turno con un UPDATE condicional (`WHERE aviso_sin_cerrar_en IS NULL`) y solo
 * el que gana el claim publica el evento. Sobrevive reinicios y replicas sin
 * ningun estado en memoria. Un turno nuevo (o el que nace de una reapertura)
 * arranca en NULL y recibe su propio aviso.
 */
export class AvisoDeTurnoSinCerrar1785412000000 implements MigrationInterface {
  name = 'AvisoDeTurnoSinCerrar1785412000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "tesoreria_cierres_caja" ADD COLUMN IF NOT EXISTS "aviso_sin_cerrar_en" timestamptz`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "tesoreria_cierres_caja" DROP COLUMN IF EXISTS "aviso_sin_cerrar_en"`);
  }
}
