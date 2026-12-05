import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * El módulo de pagos con terminal POS (contexto `pagos`): las máquinas
 * registradas por negocio y los intentos de cobro que la caja les manda.
 *
 * La API Key del comercio ante su proveedor (TUU, etc.) va en `bytea`
 * cifrada con el cofre, nunca en texto — es la credencial con la que se
 * cobra plata en su nombre. El id del intento es además la clave de
 * idempotencia ante el proveedor: un reintento es EL MISMO cobro.
 */
export class TerminalesPos1785140000000 implements MigrationInterface {
  name = 'TerminalesPos1785140000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE IF NOT EXISTS "pagos_terminales" (
         "id" uuid PRIMARY KEY,
         "tenant_id" varchar(100) NOT NULL,
         "nombre" varchar(120) NOT NULL,
         "proveedor" varchar(20) NOT NULL,
         "serial" varchar(60) NOT NULL,
         "api_key_cifrada" bytea,
         "activa" boolean NOT NULL DEFAULT true
       )`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "idx_pagos_terminales_tenant" ON "pagos_terminales" ("tenant_id")`,
    );
    await queryRunner.query(
      `CREATE TABLE IF NOT EXISTS "pagos_intentos_pos" (
         "id" uuid PRIMARY KEY,
         "tenant_id" varchar(100) NOT NULL,
         "terminal_id" uuid NOT NULL,
         "venta_id" uuid,
         "monto_pesos" bigint NOT NULL,
         "medio_pago" varchar(10) NOT NULL,
         "descripcion" varchar(140),
         "estado" varchar(15) NOT NULL,
         "referencia_proveedor" varchar(64),
         "motivo_rechazo" varchar(300),
         "autorizacion" jsonb,
         "creado" timestamptz NOT NULL,
         "vence" timestamptz NOT NULL
       )`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "idx_pagos_intentos_tenant" ON "pagos_intentos_pos" ("tenant_id")`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "idx_pagos_intentos_tenant_estado" ON "pagos_intentos_pos" ("tenant_id", "estado")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS "pagos_intentos_pos"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "pagos_terminales"`);
  }
}
