import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * UN LOTE DE FOLIOS SE CARGA UNA SOLA VEZ (P7, informe de concurrencia 3.3,
 * prueba 13).
 *
 * Un CAF es un documento del SII con identidad propia: tipo de DTE + ambiente
 * + rango. La tabla no tenía ningún único, así que el doble clic en "Subir"
 * (la respuesta tarda, el comerciante vuelve a apretar; o el navegador
 * reintenta el POST) dejaba DOS filas idénticas, las dos con saldo completo.
 * Y la repetición no esperaba a agotar la primera: con dos filas de igual
 * fecha de autorización el orden lo decide el plan de Postgres, y cada
 * asignación reescribe la fila elegida — el segundo lote podía empezar a
 * repartir folios ya usados desde la segunda boleta.
 *
 * El ambiente ES parte de la identidad: el mismo rango existe legítimamente
 * en certificación y en producción, porque los emite cada SII por separado.
 *
 * Si ya hubiera lotes repetidos, el up() ABORTA con mensaje claro y no borra
 * nada: uno de los dos puede tener folios entregados y decidir cuál queda es
 * trabajo de personas.
 */
export class UnCafPorRango1785426000000 implements MigrationInterface {
  name = 'UnCafPorRango1785426000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    const duplicados: Array<Record<string, unknown>> = await queryRunner.query(`
      SELECT tenant_id, tipo_dte, ambiente, rango_desde, rango_hasta, COUNT(*) AS repetidos
        FROM cafs
       GROUP BY tenant_id, tipo_dte, ambiente, rango_desde, rango_hasta
      HAVING COUNT(*) > 1
       LIMIT 5
    `);
    if (duplicados.length > 0) {
      throw new Error(
        'Migración abortada — cafs: hay lotes de folios cargados más de una vez ' +
          '(tenant, tipo_dte, ambiente, rango). Nada se borró: uno de los dos puede tener folios ' +
          'entregados, así que hay que decidir a mano cuál queda antes de crear el índice único. ' +
          `Primeros casos: ${JSON.stringify(duplicados)}`,
      );
    }

    await queryRunner.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS "UQ_caf_un_lote_por_rango"
        ON "cafs" ("tenant_id", "tipo_dte", "ambiente", "rango_desde", "rango_hasta")
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX IF EXISTS "UQ_caf_un_lote_por_rango"`);
  }
}
