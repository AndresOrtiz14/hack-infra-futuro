import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Lo que hace falta para mandar correos que sirvan de algo.
 *
 * `email_verificado_el` en el usuario: cuándo confirmó que el correo es suyo.
 * Nace en `null` para todos los que ya existían, y eso NO les quita nada: la
 * verificación no bloquea el sistema, solo habilita recuperar la contraseña.
 *
 * `identidad_tokens_correo`: los enlaces que viajan por correo. Guarda el HASH
 * y no el token, por el mismo motivo que las contraseñas: si se filtra un
 * respaldo, lo que hay adentro no le sirve a nadie para entrar.
 *
 * El índice va sobre el hash porque es la única forma en que se busca: llega un
 * enlace, se hashea lo que trae, y se busca eso.
 */
export class CorreoYTokens1785110000000 implements MigrationInterface {
  name = 'CorreoYTokens1785110000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "identidad_usuarios"
         ADD COLUMN IF NOT EXISTS "email_verificado_el" timestamptz`,
    );
    await queryRunner.query(
      `CREATE TABLE IF NOT EXISTS "identidad_tokens_correo" (
         "id" uuid PRIMARY KEY,
         "tenant_id" uuid NOT NULL,
         "usuario_id" uuid NOT NULL,
         "uso" varchar(24) NOT NULL,
         "token_hash" varchar(64) NOT NULL,
         "expira_el" timestamptz NOT NULL,
         "usado_el" timestamptz,
         "fecha_creacion" timestamptz NOT NULL DEFAULT now()
       )`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX IF NOT EXISTS "IDX_tokens_correo_hash" ON "identidad_tokens_correo" ("token_hash")`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_tokens_correo_usuario" ON "identidad_tokens_correo" ("usuario_id", "uso")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS "identidad_tokens_correo"`);
    await queryRunner.query(
      `ALTER TABLE "identidad_usuarios" DROP COLUMN IF EXISTS "email_verificado_el"`,
    );
  }
}
