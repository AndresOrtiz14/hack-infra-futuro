import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Sucursales: el negocio deja de asumir un solo local.
 *
 * Es el primer paso de la rearquitectura del core que pide el plan Pyme
 * (`PLAN-PRODUCTO.md` §6): "dos locales" no es una etiqueta, es que las
 * existencias de uno no son las del otro y que el arqueo de una caja no puede
 * incluir la plata de la otra.
 *
 * LO IMPORTANTE DE ESTA MIGRACIÓN es lo que hace con lo que YA existe: crea una
 * **casa matriz** por cada tenant y ahí queda parado todo el historial. Sin
 * eso, el día que el stock y la caja empiecen a filtrarse por sucursal, cada
 * negocio abriría el sistema y vería sus existencias en cero y su caja vacía,
 * porque sus datos no pertenecerían a ningún local.
 *
 * Esta migración NO etiqueta todavía stock, caja ni ventas: solo crea la
 * dimensión. El etiquetado va en migraciones siguientes, una por módulo, para
 * que cada una se pueda verificar y revertir sola.
 */
export class Sucursales1784600000000 implements MigrationInterface {
  name = 'Sucursales1784600000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "tenancy_sucursales" (
        "id" uuid NOT NULL,
        "tenant_id" character varying(100) NOT NULL,
        "nombre" character varying(150) NOT NULL,
        "codigo_sii" character varying(20),
        "direccion" character varying(200),
        "es_casa_matriz" boolean NOT NULL DEFAULT false,
        "activa" boolean NOT NULL DEFAULT true,
        CONSTRAINT "PK_tenancy_sucursales" PRIMARY KEY ("id")
      )
    `);
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_tenancy_sucursales_tenant" ON "tenancy_sucursales" ("tenant_id")`,
    );
    // Una sola casa matriz por tenant, garantizado por la base y no por
    // convención: es el local al que se le asigna todo el historial, y dos
    // dejarían la mitad de los datos apuntando al lugar equivocado.
    await queryRunner.query(
      `CREATE UNIQUE INDEX IF NOT EXISTS "UQ_tenancy_sucursales_casa_matriz" ON "tenancy_sucursales" ("tenant_id") WHERE "es_casa_matriz"`,
    );

    // La casa matriz de cada tenant que ya existe. `gen_random_uuid()` viene
    // con pgcrypto, que ya usa el resto del esquema.
    await queryRunner.query(`
      INSERT INTO "tenancy_sucursales" ("id", "tenant_id", "nombre", "es_casa_matriz", "activa")
      SELECT gen_random_uuid(), t."id"::text, 'Casa matriz', true, true
        FROM "tenancy_tenants" t
       WHERE NOT EXISTS (
         SELECT 1 FROM "tenancy_sucursales" s
          WHERE s."tenant_id" = t."id"::text AND s."es_casa_matriz"
       )
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX IF EXISTS "UQ_tenancy_sucursales_casa_matriz"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_tenancy_sucursales_tenant"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "tenancy_sucursales"`);
  }
}
