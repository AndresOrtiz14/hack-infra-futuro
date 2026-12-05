import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * HASTA CUÁNDO ESTÁ PAGADO UN NEGOCIO, Y CADA PAGO QUE LO CORRIÓ.
 *
 * El negocio sabía hasta cuándo era su prueba (`trial_hasta`) y nada más: no
 * había dónde anotar que alguien pagó ni hasta qué fecha le alcanza lo que
 * pagó. Por eso activar un plan era cambiar una etiqueta a mano en la base.
 *
 * En `tenancy_tenants`, tres columnas nulas:
 *  - `pagado_hasta`: hasta cuándo cubre lo pagado. NULO no es "vencido": es un
 *    negocio que nunca pagó por acá (el que está probando, o una activación
 *    antigua como la de don Claudio, que no vence nunca, decisión D6).
 *  - `ultimo_umbral_avisado`: el último aviso de vencimiento que se mandó
 *    (7, 3, 1 o 0 días). Es lo que hace que cada aviso salga una sola vez
 *    aunque el barrido corra de nuevo.
 *  - `estado_antes_de_suspender`: a qué estado vuelve el negocio al quitarle la
 *    suspensión. Sin esto no se distingue una prueba vencida de una activación
 *    antigua con la fecha de prueba vieja, y reactivar a la segunda la dejaría
 *    sin vender.
 *
 * `tenancy_pagos_del_plan` es el registro de cada pago, venga de la pasarela o
 * lo anote la plataforma a mano. El índice único sobre (proveedor, referencia)
 * es la idempotencia: el mismo pago avisado dos veces choca contra el índice y
 * no corre el mes dos veces.
 *
 * Aditiva: columnas nulas sin valor por defecto (no reescribe la tabla) y una
 * tabla nueva. No hay dato previo que la pueda hacer abortar.
 */
export class PagadoHastaYRegistroDePagos1785560000000 implements MigrationInterface {
  name = 'PagadoHastaYRegistroDePagos1785560000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "tenancy_tenants" ADD COLUMN IF NOT EXISTS "pagado_hasta" timestamptz`,
    );
    await queryRunner.query(
      `ALTER TABLE "tenancy_tenants" ADD COLUMN IF NOT EXISTS "ultimo_umbral_avisado" smallint`,
    );
    await queryRunner.query(
      `ALTER TABLE "tenancy_tenants" ADD COLUMN IF NOT EXISTS "estado_antes_de_suspender" character varying(20)`,
    );

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "tenancy_pagos_del_plan" (
        "id" uuid NOT NULL,
        "tenant_id" uuid NOT NULL,
        "proveedor" character varying(20) NOT NULL,
        "referencia_externa" character varying(200) NOT NULL,
        "plan" character varying(10) NOT NULL,
        "monto" integer NOT NULL,
        "periodo_desde" timestamptz NOT NULL,
        "periodo_hasta" timestamptz NOT NULL,
        "estado" character varying(20) NOT NULL DEFAULT 'aprobado',
        "registrado_por" uuid,
        "nota" text,
        "pagado_el" timestamptz NOT NULL,
        "creado_el" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "PK_tenancy_pagos_del_plan" PRIMARY KEY ("id"),
        CONSTRAINT "UQ_tenancy_pagos_del_plan_referencia" UNIQUE ("proveedor", "referencia_externa"),
        CONSTRAINT "CHK_tenancy_pagos_del_plan_monto" CHECK ("monto" >= 0),
        CONSTRAINT "CHK_tenancy_pagos_del_plan_periodo" CHECK ("periodo_hasta" > "periodo_desde"),
        CONSTRAINT "FK_tenancy_pagos_del_plan_tenant" FOREIGN KEY ("tenant_id")
          REFERENCES "tenancy_tenants"("id") ON DELETE NO ACTION ON UPDATE NO ACTION
      )
    `);
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_tenancy_pagos_del_plan_tenant" ON "tenancy_pagos_del_plan" ("tenant_id", "periodo_hasta")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS "tenancy_pagos_del_plan"`);
    await queryRunner.query(
      `ALTER TABLE "tenancy_tenants" DROP COLUMN IF EXISTS "estado_antes_de_suspender"`,
    );
    await queryRunner.query(`ALTER TABLE "tenancy_tenants" DROP COLUMN IF EXISTS "ultimo_umbral_avisado"`);
    await queryRunner.query(`ALTER TABLE "tenancy_tenants" DROP COLUMN IF EXISTS "pagado_hasta"`);
  }
}
