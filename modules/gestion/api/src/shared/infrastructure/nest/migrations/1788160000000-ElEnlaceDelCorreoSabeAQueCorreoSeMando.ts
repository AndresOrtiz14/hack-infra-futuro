import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * EL ENLACE DEL CORREO SABE A QUÉ CORREO SE MANDÓ (29-11-2026, #150 de la lista).
 *
 * Un enlace para confirmar el correo no recordaba a qué casilla se había
 * mandado: si después se cambiaba el correo de la cuenta, el enlace viejo
 * confirmaba el nuevo, aunque fuera de otra persona. Ahora cada enlace guarda
 * su correo y solo sirve mientras la cuenta tenga ese.
 *
 * Solo agrega una columna que acepta vacío: los enlaces que ya existen quedan
 * con `correo = NULL`, no toca datos ni agrega índices.
 */
export class ElEnlaceDelCorreoSabeAQueCorreoSeMando1788160000000 implements MigrationInterface {
  name = 'ElEnlaceDelCorreoSabeAQueCorreoSeMando1788160000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "identidad_tokens_correo" ADD COLUMN IF NOT EXISTS "correo" varchar(255) NULL`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "identidad_tokens_correo" DROP COLUMN IF EXISTS "correo"`);
  }
}
