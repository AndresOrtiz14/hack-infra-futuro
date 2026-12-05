import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * LA BASE APRENDE QUE UN FOLIO SE USA UNA SOLA VEZ (P7, informe de
 * concurrencia 3.3).
 *
 * `documentos_tributarios` tenía cuatro índices y ninguno tocaba `folio`:
 * cualquier camino que entregara un folio repetido —el contador del CAF
 * rebobinado por el aviso de vencimientos, un CAF cargado dos veces, mañana un
 * script de importación— escribía el documento sin que nada se quejara, y el
 * duplicado se descubría semanas después, cuando el SII rechazaba el segundo
 * papel con los dos ya en manos de dos clientes. La tabla accesoria
 * `fiscal_folios_anulados` ya tenía esta regla hecha esquema ("un folio se
 * quema UNA vez"); faltaba en la tabla que importa.
 *
 * Lo mismo para el correlativo interno de ventas. El alcance de cada índice es
 * EXACTAMENTE el alcance del advisory lock que reparte el número:
 * - comprobantes: lock por tenant+tipo_documento (boletas y facturas llevan
 *   secuencias separadas, RN-08) → único (tenant_id, tipo_documento, correlativo).
 * - notas de crédito y de débito: lock por tenant a secas (correlativo
 *   tenant-wide) → único (tenant_id, correlativo).
 *
 * OJO CON EL LÍMITE de esta red: atrapa dos FILAS con el mismo número. NO
 * atrapa la doble emisión de la misma venta (esa es la MISMA fila cambiando su
 * propio número — la cierra la relectura P5 en `emitirConCorrelativo`) ni el
 * mismo folio viajando en dos sobres (esa la cierra el reclamo P6).
 *
 * Si ya hubiera duplicados, el up() ABORTA con un mensaje claro y no borra
 * nada: decidir cuál de dos papeles entregados es el bueno es un trabajo de
 * personas, no de una migración.
 */
export class UnFolioSeUsaUnaVez1785425000000 implements MigrationInterface {
  name = 'UnFolioSeUsaUnaVez1785425000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // La columna VA PRIMERO, antes del chequeo de duplicados, porque el propio
    // chequeo la lee (`COALESCE(ambiente, ...)`). Estaba más abajo, y sobre una
    // base VACÍA —una base de test recién creada, o un despliegue desde cero—
    // el up() moría con `column "ambiente" does not exist` y ninguna migración
    // posterior llegaba a correr. En las bases donde esta migración ya está
    // aplicada el reordenamiento no cambia nada: no vuelve a ejecutarse.
    //
    // Los folios de certificación y de producción son numeraciones
    // INDEPENDIENTES (cada CAF nace en un ambiente). Sin la columna, el único
    // trataba el folio 1 del set de pruebas y el folio 1 real como el mismo
    // número, y la primera boleta de producción moría contra el índice.
    // Nullable: los documentos previos no declaran ambiente, y NULL es distinto
    // de NULL para un único de Postgres.
    await queryRunner.query(
      `ALTER TABLE "documentos_tributarios" ADD COLUMN IF NOT EXISTS "ambiente" varchar(20)`,
    );

    await this.abortarSiHayDuplicados(
      queryRunner,
      `SELECT tenant_id, tipo_dte, folio, COALESCE(ambiente, 'sin-ambiente') AS amb, COUNT(*) AS repetidos
         FROM documentos_tributarios
        WHERE folio IS NOT NULL
        GROUP BY tenant_id, tipo_dte, folio, COALESCE(ambiente, 'sin-ambiente')
       HAVING COUNT(*) > 1`,
      'documentos_tributarios: hay folios repetidos (tenant, tipo_dte, folio, ambiente)',
    );
    await this.abortarSiHayDuplicados(
      queryRunner,
      `SELECT tenant_id, tipo_documento, correlativo, COUNT(*) AS repetidos
         FROM comprobantes_venta
        WHERE correlativo IS NOT NULL
        GROUP BY tenant_id, tipo_documento, correlativo
       HAVING COUNT(*) > 1`,
      'comprobantes_venta: hay correlativos repetidos (tenant, tipo_documento, correlativo)',
    );
    await this.abortarSiHayDuplicados(
      queryRunner,
      `SELECT tenant_id, correlativo, COUNT(*) AS repetidos
         FROM notas_credito
        WHERE correlativo IS NOT NULL
        GROUP BY tenant_id, correlativo
       HAVING COUNT(*) > 1`,
      'notas_credito: hay correlativos repetidos (tenant, correlativo)',
    );
    await this.abortarSiHayDuplicados(
      queryRunner,
      `SELECT tenant_id, correlativo, COUNT(*) AS repetidos
         FROM notas_debito
        WHERE correlativo IS NOT NULL
        GROUP BY tenant_id, correlativo
       HAVING COUNT(*) > 1`,
      'notas_debito: hay correlativos repetidos (tenant, correlativo)',
    );

    await queryRunner.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS "UQ_dte_un_folio_una_vez"
        ON "documentos_tributarios" ("tenant_id", "tipo_dte", "folio", "ambiente")
        WHERE "folio" IS NOT NULL
    `);
    await queryRunner.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS "UQ_comprobantes_venta_correlativo"
        ON "comprobantes_venta" ("tenant_id", "tipo_documento", "correlativo")
        WHERE "correlativo" IS NOT NULL
    `);
    await queryRunner.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS "UQ_notas_credito_correlativo"
        ON "notas_credito" ("tenant_id", "correlativo")
        WHERE "correlativo" IS NOT NULL
    `);
    await queryRunner.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS "UQ_notas_debito_correlativo"
        ON "notas_debito" ("tenant_id", "correlativo")
        WHERE "correlativo" IS NOT NULL
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX IF EXISTS "UQ_notas_debito_correlativo"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "UQ_notas_credito_correlativo"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "UQ_comprobantes_venta_correlativo"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "UQ_dte_un_folio_una_vez"`);
    await queryRunner.query(`ALTER TABLE "documentos_tributarios" DROP COLUMN IF EXISTS "ambiente"`);
  }

  /**
   * El up() corre dentro de la transacción de la migración: lanzar acá la
   * revierte entera. El mensaje lista los primeros duplicados para que quien
   * opere sepa exactamente qué mirar antes de reintentar.
   */
  private async abortarSiHayDuplicados(
    queryRunner: QueryRunner,
    consulta: string,
    donde: string,
  ): Promise<void> {
    const duplicados: Array<Record<string, unknown>> = await queryRunner.query(`${consulta} LIMIT 5`);
    if (duplicados.length > 0) {
      throw new Error(
        `Migración abortada — ${donde}. Nada se borró: hay que resolver a mano cuál documento es el válido ` +
          `antes de crear el índice único. Primeros casos: ${JSON.stringify(duplicados)}`,
      );
    }
  }
}
