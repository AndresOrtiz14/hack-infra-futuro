import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * CUÁNDO SE LE CAMBIÓ LA CLAVE A CADA USUARIO.
 *
 * Hasta acá cambiar la contraseña no cortaba nada: las sesiones abiertas en
 * otros teléfonos seguían andando y se renovaban solas cada semana. Con esta
 * columna, toda sesión firmada antes del último cambio deja de servir.
 *
 * Nace en `null` para todos: nadie queda afuera por el despliegue. La primera
 * vez que alguien cambie su clave (él, el admin, o con el enlace del correo) se
 * llena, y desde ahí corta.
 *
 * Solo agrega una columna que admite nulos, sin valor por defecto ni índice:
 * en Postgres es un cambio de catálogo, no reescribe la tabla.
 */
export class LasSesionesMuerenAlCambiarLaClave1785700000000 implements MigrationInterface {
  name = 'LasSesionesMuerenAlCambiarLaClave1785700000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "identidad_usuarios"
         ADD COLUMN IF NOT EXISTS "credenciales_cambiadas_el" timestamptz`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "identidad_usuarios" DROP COLUMN IF EXISTS "credenciales_cambiadas_el"`,
    );
  }
}
