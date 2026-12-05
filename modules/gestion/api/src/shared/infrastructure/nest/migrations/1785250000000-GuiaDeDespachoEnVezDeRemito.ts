import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * "GUÍA DE DESPACHO" EN VEZ DE "REMITO", para los negocios que quedaron con el
 * default viejo.
 *
 * "Remito" es la palabra rioplatense: en Chile el papel que acompaña la
 * mercadería es la guía de despacho, y así la llama el SII. El preset ya dice
 * "Guía de despacho" para los negocios nuevos; esto corrige a los que se
 * registraron antes y NUNCA lo cambiaron a mano (si alguien escribió otra cosa
 * a propósito, se respeta). Es de datos, no de esquema, y se puede volver atrás.
 */
export class GuiaDeDespachoEnVezDeRemito1785250000000 implements MigrationInterface {
  name = 'GuiaDeDespachoEnVezDeRemito1785250000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `UPDATE "tenancy_configuraciones"
          SET "jsonb_terminologia" = jsonb_set("jsonb_terminologia", '{terminoRemito}', '"Guía de despacho"')
        WHERE "jsonb_terminologia"->>'terminoRemito' = 'Remito'`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `UPDATE "tenancy_configuraciones"
          SET "jsonb_terminologia" = jsonb_set("jsonb_terminologia", '{terminoRemito}', '"Remito"')
        WHERE "jsonb_terminologia"->>'terminoRemito' = 'Guía de despacho'`,
    );
  }
}
