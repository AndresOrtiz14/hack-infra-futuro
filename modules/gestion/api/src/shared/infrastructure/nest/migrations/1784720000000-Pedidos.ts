import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * El pedido que la distribuidora toma hoy para entregar mañana.
 *
 * Es una tabla propia y NO una guía de despacho en borrador: la guía descuenta
 * stock al emitirse, y un pedido no puede tocar el stock hasta que se carga el
 * camión. Confundirlos dejaría mercadería reservada que nadie sacó del depósito.
 *
 * Las LÍNEAS reusan `despacho_remitos_lineas`, que ya tiene exactamente la forma
 * que hace falta (producto, descripción, cantidad, precio) y su store. Se le
 * agrega `pedido_id` al lado de `remito_id`: una línea pertenece a uno O al
 * otro, nunca a los dos. Crear otra tabla idéntica sería duplicar un problema
 * ya resuelto, y con él su mapper y sus bugs.
 */
export class Pedidos1784720000000 implements MigrationInterface {
  name = 'Pedidos1784720000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "despacho_pedidos" (
        "id" uuid PRIMARY KEY,
        "tenant_id" varchar(100) NOT NULL,
        "sucursal_id" uuid NOT NULL,
        "cliente_id" uuid NOT NULL,
        "fecha_entrega" date NOT NULL,
        "estado" varchar(15) NOT NULL,
        "notas" text,
        "documento_id" uuid,
        "fecha_creacion" timestamptz NOT NULL DEFAULT now()
      )
    `);
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_despacho_pedidos_pendientes"
         ON "despacho_pedidos" ("tenant_id", "sucursal_id", "estado", "fecha_entrega")`,
    );

    // `remito_id` pasa a NULLABLE porque ahora una línea puede ser de un pedido.
    await queryRunner.query(
      `ALTER TABLE "despacho_remitos_lineas" ADD COLUMN IF NOT EXISTS "pedido_id" uuid`,
    );
    await queryRunner.query(
      `ALTER TABLE "despacho_remitos_lineas" ALTER COLUMN "remito_id" DROP NOT NULL`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_despacho_lineas_pedido"
         ON "despacho_remitos_lineas" ("pedido_id")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_despacho_lineas_pedido"`);
    await queryRunner.query(
      `ALTER TABLE "despacho_remitos_lineas" DROP COLUMN IF EXISTS "pedido_id"`,
    );
    await queryRunner.query(`DROP TABLE IF EXISTS "despacho_pedidos"`);
  }
}
