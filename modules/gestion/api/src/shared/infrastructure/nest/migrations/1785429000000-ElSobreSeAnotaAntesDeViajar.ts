import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * EL SOBRE SE ANOTA ANTES DE VIAJAR (P4, informe de concurrencia 3.3).
 *
 * `enviarSobre` es una llamada de red irreversible y el sobre recién se
 * persistía DESPUÉS, con el TrackId en mano. Un crash en ese hueco dejaba al
 * SII con un sobre recibido del que el sistema no sabía nada: los mismos
 * folios se volvían a mandar en la corrida siguiente, en un segundo sobre.
 *
 * Ahora el sobre nace en 'enviando' y SIN track, se persiste antes de llamar
 * al proveedor, y con la respuesta pasa a 'enviado'. Para eso `track_id`
 * tiene que aceptar null. Un sobre que quede 'enviando' para siempre es la
 * constancia de que ese envío PUDO haber llegado — antes no quedaba nada.
 */
export class ElSobreSeAnotaAntesDeViajar1785429000000 implements MigrationInterface {
  name = 'ElSobreSeAnotaAntesDeViajar1785429000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "sobres_envio" ALTER COLUMN "track_id" DROP NOT NULL`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // En el esquema viejo no existen los estados sin track. Las constancias
    // 'enviando'/'fallido' se borran: ningún DTE las referencia (sobre_id se
    // escribe recién con el envío exitoso), así que no se pierde nada más que
    // el rastro del intento, que el esquema viejo tampoco sabía contar.
    await queryRunner.query(`DELETE FROM "sobres_envio" WHERE "estado" IN ('enviando', 'fallido')`);
    await queryRunner.query(`UPDATE "sobres_envio" SET "track_id" = '' WHERE "track_id" IS NULL`);
    await queryRunner.query(`ALTER TABLE "sobres_envio" ALTER COLUMN "track_id" SET NOT NULL`);
  }
}
