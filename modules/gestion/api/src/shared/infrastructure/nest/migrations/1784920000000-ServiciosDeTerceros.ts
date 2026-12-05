import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Recargas, Bip! y pago de cuentas: plata que pasa por la caja y NO es venta.
 *
 * El cliente deja $5.000 para cargar el celular: esa plata está en el cajón
 * pero casi toda es de la compañía, y lo único que gana el negocio es la
 * comisión. Cargarlo como venta —la única forma que había— le declaraba al SII
 * IVA débito por plata que nunca fue suya, y encima inflaba "cuánto vendí"
 * hasta dejar el margen sin significado.
 */
export class ServiciosDeTerceros1784920000000 implements MigrationInterface {
  name = 'ServiciosDeTerceros1784920000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "tesoreria_servicios_terceros" (
        "id" uuid PRIMARY KEY,
        "tenant_id" varchar(100) NOT NULL,
        "nombre" varchar(80) NOT NULL,
        "tipo_comision" varchar(12) NOT NULL,
        "valor" numeric(10,2) NOT NULL,
        "activo" boolean NOT NULL DEFAULT true
      )
    `);
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_servicios_terceros_tenant"
         ON "tesoreria_servicios_terceros" ("tenant_id")`,
    );
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "tesoreria_operaciones_servicio" (
        "id" uuid PRIMARY KEY,
        "tenant_id" varchar(100) NOT NULL,
        "sucursal_id" uuid NOT NULL,
        "servicio_id" uuid NOT NULL,
        "nombre_servicio" varchar(80) NOT NULL,
        "recibido" integer NOT NULL,
        "comision" integer NOT NULL,
        "referencia" varchar(60),
        "cuenta_id" uuid NOT NULL,
        "medio_pago" varchar(20) NOT NULL,
        "fecha" timestamptz NOT NULL
      )
    `);
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_operaciones_servicio_periodo"
         ON "tesoreria_operaciones_servicio" ("tenant_id", "sucursal_id", "fecha")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS "tesoreria_operaciones_servicio"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "tesoreria_servicios_terceros"`);
  }
}
