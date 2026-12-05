import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * A QUÉ CUENTA VA CADA MEDIO DE PAGO, por local.
 *
 * Hasta acá TODO cobro, fuera efectivo, débito, crédito o transferencia, iba a
 * la misma cuenta: la que el cajero elegía a mano en cada pantalla (siempre la
 * misma, o la primera de la lista). El saldo de "la caja" mezclaba el papel del
 * cajón con plata que estaba en Transbank o en el banco, y mentía todos los
 * días. Y el cierre no podía cuadrar por medio porque no había saldo por medio.
 *
 * Esta tabla es la configuración que lo separa: un mapa medio → cuenta por
 * local, que el backend aplica en todos los puntos de cobro. El cajero deja de
 * elegir cuenta.
 *
 * `sucursal_id` va NULL para la configuración del negocio (sin local activo) y
 * con valor para la de cada local; el único parcial cubre los dos casos.
 *
 * NO TOCA NINGÚN COBRO NI MOVIMIENTO EXISTENTE: los históricos quedan donde
 * están, con los saldos que ya se arquearon y cerraron. Solo los cobros nuevos
 * se enrutan. Reasignar lo viejo cambiaría cierres ya hechos.
 */
export class DestinoPorMedioDePago1785200000000 implements MigrationInterface {
  name = 'DestinoPorMedioDePago1785200000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "tesoreria_destino_por_medio" (
        "id" uuid PRIMARY KEY,
        "tenant_id" character varying(100) NOT NULL,
        "sucursal_id" uuid,
        "medio_pago" character varying(20) NOT NULL,
        "cuenta_id" uuid NOT NULL,
        "actualizado_en" timestamptz NOT NULL DEFAULT now()
      )
    `);
    await queryRunner.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS "UQ_destino_por_medio_local"
        ON "tesoreria_destino_por_medio" ("tenant_id", "sucursal_id", "medio_pago")
        WHERE "sucursal_id" IS NOT NULL
    `);
    await queryRunner.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS "UQ_destino_por_medio_negocio"
        ON "tesoreria_destino_por_medio" ("tenant_id", "medio_pago")
        WHERE "sucursal_id" IS NULL
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS "tesoreria_destino_por_medio"`);
  }
}
