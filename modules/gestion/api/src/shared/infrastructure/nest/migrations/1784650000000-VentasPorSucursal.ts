import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Cada venta, nota y guía queda registrada en el local donde se hizo.
 *
 * Es lo que le permite al dueño responder la pregunta que hace todos los días
 * cuando tiene dos locales: cuánto vendió cada uno. Hasta acá todas las ventas
 * caían en una bolsa común y no había forma de separarlas.
 *
 * TRES DECISIONES QUE NO SON OBVIAS:
 *
 *  1. El CORRELATIVO no cambia: sigue siendo del negocio y por tipo de
 *     documento, no por local. Los folios de una boleta o una factura salen de
 *     un CAF que el SII le da al RUT de la empresa, no a la sucursal; numerar
 *     por local rompería la secuencia que el SII exige. Lo que identifica al
 *     local ante el SII es el código de sucursal (`CdgSIISucur`), que va en el
 *     documento, no en el número.
 *
 *  2. `sucursal_id` queda NOT NULL en comprobantes y guías: una venta ocurre
 *     siempre en un local concreto. Dejarlo nullable habilitaría ventas que no
 *     son de nadie, que es exactamente lo que no se quiere poder contar.
 *
 *  3. Las notas de crédito y débito quedan NULLABLE: una devolución se puede
 *     recibir en un local distinto al de la venta, y forzarla al local del
 *     documento original sería inventar un dato.
 */
export class VentasPorSucursal1784650000000 implements MigrationInterface {
  name = 'VentasPorSucursal1784650000000';

  private static readonly TABLAS = [
    'comprobantes_venta',
    'notas_credito',
    'notas_debito',
    'despacho_remitos',
  ];

  public async up(queryRunner: QueryRunner): Promise<void> {
    for (const tabla of VentasPorSucursal1784650000000.TABLAS) {
      await queryRunner.query(`ALTER TABLE "${tabla}" ADD COLUMN IF NOT EXISTS "sucursal_id" uuid`);
      // Lo que ya existe es de la casa matriz: hasta hoy el negocio tenía un
      // solo local aunque no se llamara así.
      await queryRunner.query(`
        UPDATE "${tabla}" t
           SET "sucursal_id" = s."id"
          FROM "tenancy_sucursales" s
         WHERE s."tenant_id" = t."tenant_id"
           AND s."es_casa_matriz"
           AND t."sucursal_id" IS NULL
      `);
      await queryRunner.query(
        `CREATE INDEX IF NOT EXISTS "IDX_${tabla}_sucursal" ON "${tabla}" ("tenant_id", "sucursal_id")`,
      );
    }

    // Si quedó una venta sin local, su tenant no tiene casa matriz: se la crea,
    // igual que en la migración de stock, en vez de dejar la app sin arrancar.
    await queryRunner.query(`
      INSERT INTO "tenancy_sucursales" ("id", "tenant_id", "nombre", "es_casa_matriz", "activa")
      SELECT gen_random_uuid(), v."tenant_id", 'Casa matriz', true, true
        FROM (SELECT DISTINCT "tenant_id" FROM "comprobantes_venta" WHERE "sucursal_id" IS NULL) v
       WHERE NOT EXISTS (
             SELECT 1 FROM "tenancy_sucursales" m
              WHERE m."tenant_id" = v."tenant_id" AND m."es_casa_matriz"
       )
    `);
    for (const tabla of VentasPorSucursal1784650000000.TABLAS) {
      await queryRunner.query(`
        UPDATE "${tabla}" t
           SET "sucursal_id" = s."id"
          FROM "tenancy_sucursales" s
         WHERE s."tenant_id" = t."tenant_id"
           AND s."es_casa_matriz"
           AND t."sucursal_id" IS NULL
      `);
    }

    // Ver decisión (2) y (3) del docstring: obligatorio donde la operación
    // ocurre en un local, opcional donde puede cruzarse entre locales.
    await queryRunner.query(
      `ALTER TABLE "comprobantes_venta" ALTER COLUMN "sucursal_id" SET NOT NULL`,
    );
    await queryRunner.query(`ALTER TABLE "despacho_remitos" ALTER COLUMN "sucursal_id" SET NOT NULL`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    for (const tabla of VentasPorSucursal1784650000000.TABLAS) {
      await queryRunner.query(`DROP INDEX IF EXISTS "IDX_${tabla}_sucursal"`);
      await queryRunner.query(`ALTER TABLE "${tabla}" DROP COLUMN IF EXISTS "sucursal_id"`);
    }
  }
}
