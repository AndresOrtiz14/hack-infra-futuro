import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * EL LOTE DE FOLIOS SABE DE QUÉ RUT ES (01-12-2026, hallazgo F1.2 del ciclo
 * fiscal).
 *
 * El mismo archivo de folios se podía cargar en dos negocios con el mismo RUT:
 * los choques se revisaban solo dentro de cada negocio, y los dos repartían
 * los mismos folios. Para poder preguntar "¿otro negocio ya tiene estos folios
 * de este RUT?" sin abrir cada archivo, la fila guarda el RUT que el SII
 * escribió en el archivo (`<RE>`), sin puntos.
 *
 * Nullable y sin índice único: las filas viejas quedan en NULL. No se llenan
 * acá porque el archivo está cifrado con la llave maestra (`cofre:v1:`) y SQL
 * no lo puede leer; la revisión abre el archivo de las filas en NULL que
 * podrían chocar (`TypeOrmCafRepository.loteDeOtroNegocio`). Cada lote nuevo
 * se guarda con su RUT.
 */
export class ElLoteDeFoliosSabeDeQueRut1788170000000 implements MigrationInterface {
  name = 'ElLoteDeFoliosSabeDeQueRut1788170000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE cafs ADD COLUMN rut_emisor varchar(20) NULL`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE cafs DROP COLUMN rut_emisor`);
  }
}
