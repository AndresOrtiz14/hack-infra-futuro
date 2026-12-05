import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * El evento del outbox se lleva consigo el local donde ocurrió.
 *
 * POR QUÉ: el poller corre fuera de cualquier request, así que no tiene local
 * activo. Desde que el stock es de cada local, redespachar un
 * `comprobante.emitido` desde la cola fallaba con "no hay local activo" y la
 * fila quedaba trabada reintentando para siempre — la venta quedaba hecha y el
 * stock sin descontar. Guardar el local en la fila es el mismo remedio que ya
 * se le aplicó al tenant, que tampoco viaja en el payload.
 *
 * Queda NULLABLE a propósito: hay eventos que no son de ningún local (dar de
 * alta un producto, crear un cliente). Para esos, el poller no abre scope de
 * sucursal y el handler ve exactamente lo mismo que veía antes.
 */
export class OutboxPorSucursal1784630000000 implements MigrationInterface {
  name = 'OutboxPorSucursal1784630000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "outbox_events" ADD COLUMN IF NOT EXISTS "sucursal_id" uuid`,
    );
    // Lo que quedó pendiente de antes de las sucursales se despacha en la casa
    // matriz, que es donde ocurrió todo hasta ahora.
    await queryRunner.query(`
      UPDATE "outbox_events" o
         SET "sucursal_id" = s."id"
        FROM "tenancy_sucursales" s
       WHERE s."tenant_id" = o."tenant_id"
         AND s."es_casa_matriz"
         AND o."sucursal_id" IS NULL
         AND o."published_at" IS NULL
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "outbox_events" DROP COLUMN IF EXISTS "sucursal_id"`);
  }
}
