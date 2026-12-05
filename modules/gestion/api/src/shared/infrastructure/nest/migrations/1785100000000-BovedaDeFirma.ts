import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * El certificado digital de cada negocio, guardado cifrado en su propia fila.
 *
 * Hasta ahora el archivo vivía en una variable del servidor, que es UNA SOLA:
 * con más de un cliente, el sistema le habría firmado los documentos de todos
 * con el certificado de uno, y cada boleta habría salido con el RUT equivocado
 * ante el SII. Por eso pasa a estar junto al certificado del negocio al que
 * pertenece.
 *
 * Van en `bytea` y no en texto porque son bloques binarios (el vector, el sello
 * y el contenido, todo junto). Nacen en `null`: los certificados ya cargados
 * tienen sus datos públicos pero no su archivo, y hay que volver a subirlo.
 */
export class BovedaDeFirma1785100000000 implements MigrationInterface {
  name = 'BovedaDeFirma1785100000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "certificados_digitales"
         ADD COLUMN IF NOT EXISTS "pfx_cifrado" bytea,
         ADD COLUMN IF NOT EXISTS "password_cifrado" bytea`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "certificados_digitales"
         DROP COLUMN IF EXISTS "pfx_cifrado",
         DROP COLUMN IF EXISTS "password_cifrado"`,
    );
  }
}
