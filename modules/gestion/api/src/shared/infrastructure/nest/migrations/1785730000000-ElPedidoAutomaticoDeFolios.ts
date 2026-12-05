import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * EL PEDIDO AUTOMÁTICO DE FOLIOS.
 *
 * El dueño elige, por tipo de documento, que el sistema le pida folios al SII
 * solo: cuántos cada vez y cada cuántos días revisar. Esta tabla guarda esa
 * elección y cómo le fue al último intento. Una fila por tipo por negocio, y
 * esa es la clave.
 *
 * `pidiendo_desde` es el candado: pedir folios no se deshace, y dos procesos
 * pidiendo a la vez queman dos rangos. Se toma con un UPDATE condicional y se
 * suelta al registrar el resultado.
 *
 * Los CHECK repiten las reglas del dominio (`pedido-automatico-de-folios.entity.ts`)
 * a propósito: es la última barrera para un número tipeado de más.
 *
 * Solo agrega: no lee ni cambia ninguna fila existente, así que no puede abortar
 * contra los datos de producción.
 */
export class ElPedidoAutomaticoDeFolios1785730000000 implements MigrationInterface {
  name = 'ElPedidoAutomaticoDeFolios1785730000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "fiscal_pedido_automatico_folios" (
        "tenant_id" character varying(100) NOT NULL,
        "tipo_dte" integer NOT NULL,
        "activo" boolean NOT NULL DEFAULT false,
        "cantidad" integer NOT NULL,
        "cada_dias" integer NOT NULL,
        "proxima_revision" timestamptz,
        "ultimo_intento_en" timestamptz,
        "ultimo_resultado" character varying(20),
        "ultimo_desde" integer,
        "ultimo_hasta" integer,
        "ultimo_mensaje" text,
        "fallos_seguidos" integer NOT NULL DEFAULT 0,
        "pidiendo_desde" timestamptz,
        "actualizado_en" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "PK_fiscal_pedido_automatico_folios" PRIMARY KEY ("tenant_id", "tipo_dte"),
        CONSTRAINT "CHK_fiscal_pedido_automatico_folios_cantidad" CHECK ("cantidad" BETWEEN 1 AND 5000),
        CONSTRAINT "CHK_fiscal_pedido_automatico_folios_cada_dias" CHECK ("cada_dias" IN (1, 7, 15, 30)),
        CONSTRAINT "CHK_fiscal_pedido_automatico_folios_resultado"
          CHECK ("ultimo_resultado" IS NULL OR "ultimo_resultado" IN ('pedido', 'rechazado', 'error'))
      )
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE "fiscal_pedido_automatico_folios"`);
  }
}
