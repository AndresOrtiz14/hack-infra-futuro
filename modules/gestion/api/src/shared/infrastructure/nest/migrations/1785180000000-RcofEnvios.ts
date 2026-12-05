import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * EL RASTRO DEL RESUMEN DE VENTAS DIARIAS (RCOF).
 *
 * Quien emite boletas le debe al SII un reporte POR DÍA: cuántas boletas, qué
 * folios, cuánta plata. Esta tabla guarda cada envío de ese reporte: qué día
 * reporta, con qué secuencia, el track id que devolvió el SII, y el veredicto.
 *
 * EL XML VA COMPLETO en su fila: la firma cubre cada byte, así que un reenvío
 * del mismo reporte tiene que salir idéntico — reconstruirlo sería otro
 * documento. Y ante un rechazo, el XML exacto que el SII vio es la evidencia.
 *
 * El único parcial por (tenant, dia) sobre los 'enviado' evita el error del
 * cron con dos instancias: dos reportes del mismo día en vuelo a la vez. Las
 * filas resueltas no entran en el índice porque un día rechazado SÍ vuelve a
 * enviarse, con secuencia siguiente.
 */
export class RcofEnvios1785180000000 implements MigrationInterface {
  name = 'RcofEnvios1785180000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "fiscal_rcof_envios" (
        "id" uuid PRIMARY KEY,
        "tenant_id" character varying(100) NOT NULL,
        "dia" date NOT NULL,
        "secuencia" integer NOT NULL,
        "track_id" character varying(30) NOT NULL,
        "xml" text NOT NULL,
        "estado" character varying(15) NOT NULL,
        "glosa" text,
        "enviado_en" timestamptz NOT NULL,
        "resuelto_en" timestamptz,
        CONSTRAINT "UQ_rcof_tenant_dia_secuencia" UNIQUE ("tenant_id", "dia", "secuencia")
      )
    `);
    await queryRunner.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS "UQ_rcof_en_vuelo_por_dia"
        ON "fiscal_rcof_envios" ("tenant_id", "dia")
        WHERE "estado" = 'enviado'
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IX_rcof_pendientes"
        ON "fiscal_rcof_envios" ("tenant_id", "estado")
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS "fiscal_rcof_envios"`);
  }
}
