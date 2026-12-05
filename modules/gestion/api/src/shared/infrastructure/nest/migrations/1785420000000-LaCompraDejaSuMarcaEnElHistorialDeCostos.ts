import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * La referencia de la compra en el historial de costos, como MARCA de
 * idempotencia de la ponderación.
 *
 * El incidente que la motiva (auditoría de concurrencia, hallazgo del costo
 * ponderado): el recálculo del costo corría DESPUÉS del commit de la entrada
 * de stock y sin marca propia. Si el proceso se caía en ese hueco (deploy,
 * reinicio), la reentrega del evento salía por "ya-aplicado" antes de llegar
 * al costo, y el margen quedaba falso PARA SIEMPRE. Y si se dejaba que el
 * reintento recalculara sin marca, una reentrega tardía lo aplicaba DOS veces.
 *
 * Con la referencia acá, el renglón del historial que la ponderación escribe
 * en la MISMA transacción que el costo es la marca: existe el renglón = ya se
 * ponderó. El único parcial es la regla en la base, no un acuerdo entre
 * procesos — mismo criterio que `inventario_movimientos`.
 *
 * `NULL` para los cambios manuales y los renglones históricos: esos no vienen
 * de un documento y no compiten entre sí (por eso el índice es parcial).
 */
export class LaCompraDejaSuMarcaEnElHistorialDeCostos1785420000000 implements MigrationInterface {
  name = 'LaCompraDejaSuMarcaEnElHistorialDeCostos1785420000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "catalogo_historial_costos" ADD COLUMN IF NOT EXISTS "referencia_id" varchar(200) NULL`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX IF NOT EXISTS "UQ_catalogo_historial_costos_tenant_referencia"
         ON "catalogo_historial_costos" ("tenant_id", "referencia_id")
         WHERE "referencia_id" IS NOT NULL`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX IF EXISTS "UQ_catalogo_historial_costos_tenant_referencia"`);
    await queryRunner.query(`ALTER TABLE "catalogo_historial_costos" DROP COLUMN IF EXISTS "referencia_id"`);
  }
}
