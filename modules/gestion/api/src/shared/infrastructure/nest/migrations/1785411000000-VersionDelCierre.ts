import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * VERSION OPTIMISTA EN EL CIERRE DE CAJA (P4).
 *
 * El guardado del cierre era un `save()` de la fila completa: un upsert donde
 * gana el ultimo. Dos cierres del mismo turno (el cajero desde el punto de
 * venta y el dueño desde su pantalla, con otro numero contado) grababan los
 * dos, quedaba el arqueo del que commiteo ultimo — un conteo que uno de los
 * dos nunca hizo, con su nombre — y salian DOS avisos de caja cerrada.
 *
 * Con la columna `version`, toda escritura del turno pasa a ser un UPDATE
 * condicional `WHERE id = :id AND version = :v` (el patron que ya funciona en
 * `restaurant_comandas`): el segundo en llegar afecta cero filas y recibe un
 * error de negocio en vez de pisar. Las filas existentes arrancan en 0, que
 * es lo que hidrata el mapper para todo cierre anterior a la columna.
 */
export class VersionDelCierre1785411000000 implements MigrationInterface {
  name = 'VersionDelCierre1785411000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "tesoreria_cierres_caja" ADD COLUMN IF NOT EXISTS "version" integer NOT NULL DEFAULT 0`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "tesoreria_cierres_caja" DROP COLUMN IF EXISTS "version"`);
  }
}
