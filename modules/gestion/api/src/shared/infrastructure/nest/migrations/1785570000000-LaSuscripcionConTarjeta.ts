import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * LA SUSCRIPCIÓN CON TARJETA DE CADA NEGOCIO (O3-RF11).
 *
 * Una fila por negocio con lo que sabemos del cobro mensual en la pasarela:
 * el cliente y la suscripción en Flow, el plan, el estado, la marca y los
 * últimos 4 de la tarjeta, y el próximo cobro. Lo pagado de verdad no va acá:
 * va en `tenancy_pagos_del_plan`, que es lo que corre el `pagadoHasta`.
 *
 * - Una por negocio (índice único en `tenant_id`): el que cancela y vuelve a
 *   pagar reutiliza la suya.
 * - Una suscripción de la pasarela no puede quedar colgada de dos negocios
 *   (índice único parcial en proveedor y suscripción externa).
 * - La sincronización diaria y el aviso de pago buscan por proveedor y estado.
 * - `origen_de_vuelta`: el origen del front desde donde se pidió pagar, ya
 *   validado. Ahí vive la sesión del navegador, y ahí se lo devuelve.
 *
 * Aditiva pura: tabla nueva, nada que migrar ni verificar en producción.
 */
export class LaSuscripcionConTarjeta1785570000000 implements MigrationInterface {
  name = 'LaSuscripcionConTarjeta1785570000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE "suscripciones_suscripciones" (
         "id" uuid NOT NULL,
         "tenant_id" uuid NOT NULL,
         "proveedor" character varying(20) NOT NULL,
         "plan" character varying(20) NOT NULL,
         "estado" character varying(20) NOT NULL,
         "cliente_externo_id" character varying(100),
         "suscripcion_externa_id" character varying(100),
         "tarjeta_marca" character varying(40),
         "tarjeta_ultimos4" character varying(4),
         "proximo_cobro" TIMESTAMP WITH TIME ZONE,
         "origen_de_vuelta" character varying(200),
         "creada_el" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
         "actualizada_el" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
         "cancelada_el" TIMESTAMP WITH TIME ZONE,
         CONSTRAINT "PK_suscripciones_suscripciones" PRIMARY KEY ("id")
       )`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_suscripciones_una_por_negocio" ON "suscripciones_suscripciones" ("tenant_id")`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_suscripciones_externa" ON "suscripciones_suscripciones" ("proveedor", "suscripcion_externa_id") ` +
        `WHERE "suscripcion_externa_id" IS NOT NULL`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_suscripciones_por_cobrar" ON "suscripciones_suscripciones" ("proveedor", "estado")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_suscripciones_por_cobrar"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "UQ_suscripciones_externa"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "UQ_suscripciones_una_por_negocio"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "suscripciones_suscripciones"`);
  }
}
