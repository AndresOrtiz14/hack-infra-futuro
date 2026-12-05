import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * COBRAR CON GETNET Y TRANSBANK POR EL AGENTE DEL LOCAL (pagos), desde el 29-10-2026.
 *
 * Esas máquinas solo se dejan hablar desde el local (Getnet por el wifi,
 * Transbank por el cable del computador de la caja): el servidor no llega a
 * ellas. La pantalla le pide el cobro al agente instalado en ese computador, y
 * el agente firma cómo terminó con una llave Ed25519 que nunca sale de él.
 *
 * - `pagos_agentes_del_local`: la llave PÚBLICA del agente de cada local
 *   (32 bytes en base64), que registra un administrador desde la pantalla al
 *   emparejar el computador. Con ella solo se revisa una firma.
 * - `pagos_constancias_del_agente`: la constancia firmada que trajo la
 *   pantalla, tal cual llegó, una por cobro. Es lo que el adaptador de esas
 *   máquinas lee cuando se le pregunta cómo va un cobro.
 *
 * Solo crea tablas nuevas: no puede chocar con datos.
 */
export class CobrosPorElAgente1787300300000 implements MigrationInterface {
  name = 'CobrosPorElAgente1787300300000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE IF NOT EXISTS "pagos_agentes_del_local" (
         "tenant_id" varchar(100) NOT NULL,
         "sucursal_id" uuid NOT NULL,
         "agente_id" varchar(64),
         "llave_cobros" varchar(64) NOT NULL,
         "guardado_por" varchar(64),
         "guardado_en" timestamptz NOT NULL,
         CONSTRAINT "PK_pagos_agentes_del_local" PRIMARY KEY ("tenant_id", "sucursal_id"),
         CONSTRAINT "CHK_pagos_agentes_del_local_tenant" CHECK ("tenant_id" <> '__default__')
       )`,
    );
    await queryRunner.query(
      `CREATE TABLE IF NOT EXISTS "pagos_constancias_del_agente" (
         "intento_id" uuid NOT NULL,
         "tenant_id" varchar(100) NOT NULL,
         "firmado" text NOT NULL,
         "firma" varchar(128) NOT NULL,
         "recibida_el" timestamptz NOT NULL,
         CONSTRAINT "PK_pagos_constancias_del_agente" PRIMARY KEY ("intento_id"),
         CONSTRAINT "CHK_pagos_constancias_del_agente_tenant" CHECK ("tenant_id" <> '__default__')
       )`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS "pagos_constancias_del_agente"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "pagos_agentes_del_local"`);
  }
}
