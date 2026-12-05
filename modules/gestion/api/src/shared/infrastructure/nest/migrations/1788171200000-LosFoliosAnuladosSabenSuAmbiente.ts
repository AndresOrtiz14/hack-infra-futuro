import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * LOS FOLIOS ANULADOS SABEN DE QUÉ AMBIENTE SON (hallazgo F1.7 del ciclo
 * fiscal del 01-12).
 *
 * Los folios de certificación y los de producción son numeraciones distintas
 * (cada lote nace en un ambiente), pero el registro de anulados tenía un único
 * por (negocio, tipo, folio). El folio 5 anulado en pruebas hacía que el 5 de
 * producción no se pudiera anular: la reemisión chocaba contra el índice, y la
 * anulación de una caja lo saltaba en silencio (`orIgnore`) sin que llegara al
 * resumen diario.
 *
 * El único pasa a ser por (negocio, ambiente, tipo, folio). Es MENOS estricto
 * que el de antes, así que no puede chocar con las filas que ya hay.
 *
 * LAS FILAS QUE YA ESTÁN, en este orden:
 * 1. con documento: el ambiente del documento;
 * 2. sin documento (las de una caja perdida): el del folio apartado por la caja
 *    que se anuló con ese número, el de la misma hora primero;
 * 3. si no: el del lote que contiene ese folio, si hay uno solo de ese tipo;
 * 4. y si nada de eso lo dice, queda sin ambiente (NULL), y los libros lo
 *    cuentan igual que al documento sin ambiente: en los dos (R1.8 del repaso
 *    fiscal, 02-12-2026). Antes quedaba como certificación, y si era de
 *    producción desaparecía del Excel del contador y del resumen diario. Un
 *    folio de pruebas de más en un informe se explica; uno de producción de
 *    menos es un salto en la numeración.
 *
 * NULL Y EL ÚNICO: en Postgres dos NULL no son iguales, así que una fila sin
 * ambiente no choca con nada. No abre duplicados: las que quedan sin ambiente
 * venían del único viejo (negocio, tipo, folio), una por folio, y el código
 * nuevo siempre anota el ambiente. Lo único que deja pasar es que el mismo
 * número se anote después en un ambiente con ambiente conocido, que es lo
 * mismo que pasaba con la fila supuesta de certificación.
 *
 * SIN DEFAULT: el servidor de antes, que sigue andando mientras se despliega el
 * nuevo, inserta sin esta columna. Con el default de certificación, lo que
 * anulara en producción en esa ventana también desaparecía de los libros; sin
 * default queda NULL y se cuenta.
 */
export class LosFoliosAnuladosSabenSuAmbiente1788171200000 implements MigrationInterface {
  name = 'LosFoliosAnuladosSabenSuAmbiente1788171200000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "fiscal_folios_anulados" ADD COLUMN IF NOT EXISTS "ambiente" varchar(20)`,
    );
    await queryRunner.query(`
      UPDATE "fiscal_folios_anulados" fa
         SET "ambiente" = dt."ambiente"
        FROM "documentos_tributarios" dt
       WHERE fa."ambiente" IS NULL
         AND dt."id" = fa."dte_id" AND dt."tenant_id" = fa."tenant_id"
         AND dt."ambiente" IS NOT NULL
    `);
    await queryRunner.query(`
      UPDATE "fiscal_folios_anulados" fa
         SET "ambiente" = (
               SELECT c."ambiente" FROM "fiscal_folios_de_la_caja" c
                WHERE c."tenant_id" = fa."tenant_id" AND c."tipo_dte" = fa."tipo_dte"
                  AND c."folio" = fa."folio" AND c."anulado_en" IS NOT NULL
                ORDER BY (c."anulado_en" = fa."anulado_en") DESC
                LIMIT 1
             )
       WHERE fa."ambiente" IS NULL AND fa."dte_id" IS NULL
    `);
    await queryRunner.query(`
      UPDATE "fiscal_folios_anulados" fa
         SET "ambiente" = (
               SELECT MIN(caf."ambiente") FROM "cafs" caf
                WHERE caf."tenant_id" = fa."tenant_id" AND caf."tipo_dte" = fa."tipo_dte"
                  AND fa."folio" BETWEEN caf."rango_desde" AND caf."rango_hasta"
               HAVING COUNT(DISTINCT caf."ambiente") = 1
             )
       WHERE fa."ambiente" IS NULL
    `);
    await queryRunner.query(
      `ALTER TABLE "fiscal_folios_anulados" DROP CONSTRAINT IF EXISTS "UQ_folio_anulado_una_vez"`,
    );
    await queryRunner.query(`
      ALTER TABLE "fiscal_folios_anulados"
        ADD CONSTRAINT "UQ_folio_anulado_una_vez_por_ambiente"
        UNIQUE ("tenant_id", "ambiente", "tipo_dte", "folio")
    `);
  }

  /**
   * Vuelve al único de antes, que es MÁS estricto: si mientras tanto se anuló
   * el mismo número en los dos ambientes, no se puede volver sin decidir a
   * mano cuál fila queda. En ese caso aborta sin borrar nada.
   */
  public async down(queryRunner: QueryRunner): Promise<void> {
    const repetidos = (await queryRunner.query(`
      SELECT "tenant_id", "tipo_dte", "folio", COUNT(*) AS "cuantos"
        FROM "fiscal_folios_anulados"
       GROUP BY "tenant_id", "tipo_dte", "folio"
      HAVING COUNT(*) > 1
       LIMIT 5
    `)) as Array<Record<string, unknown>>;
    if (repetidos.length > 0) {
      throw new Error(
        'No se puede volver al único por (negocio, tipo, folio): hay folios anulados en los dos ambientes. ' +
          `Nada se borró. Primeros casos: ${JSON.stringify(repetidos)}`,
      );
    }
    await queryRunner.query(
      `ALTER TABLE "fiscal_folios_anulados" DROP CONSTRAINT IF EXISTS "UQ_folio_anulado_una_vez_por_ambiente"`,
    );
    await queryRunner.query(`
      ALTER TABLE "fiscal_folios_anulados"
        ADD CONSTRAINT "UQ_folio_anulado_una_vez" UNIQUE ("tenant_id", "tipo_dte", "folio")
    `);
    await queryRunner.query(`ALTER TABLE "fiscal_folios_anulados" DROP COLUMN IF EXISTS "ambiente"`);
  }
}
