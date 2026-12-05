import { MigrationInterface, QueryRunner } from "typeorm";

/**
 * Datos fiscales del emisor POR TENANT (§9.2 del plan de producto).
 *
 * Hasta acá el emisor salía de variables de entorno (`EmisorEnvAdapter`), o sea
 * uno solo para toda la instalación: dos tenants emitían con el mismo RUT, así
 * que el multi-empresa real era imposible. `tenant_id` es la PK porque hay
 * exactamente un emisor por tenant (se edita, no se acumula historial).
 *
 * La tabla nace VACÍA a propósito: `EmisorTenantAdapter` cae a las variables de
 * entorno mientras un tenant no tenga fila, para no dejar sin emitir a las
 * instalaciones de un solo contribuyente que ya venían andando.
 */
export class FiscalEmisorPorTenant1784480000000 implements MigrationInterface {
    name = 'FiscalEmisorPorTenant1784480000000'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`CREATE TABLE "fiscal_emisores" ("tenant_id" character varying(100) NOT NULL, "rut" character varying(12) NOT NULL, "razon_social" character varying(200) NOT NULL, "giro" character varying(200) NOT NULL, "actividad_economica" character varying(200) NOT NULL, "direccion_origen" character varying(200) NOT NULL, "comuna_origen" character varying(100) NOT NULL, "fecha_resolucion" character varying(10) NOT NULL, "numero_resolucion" integer NOT NULL, CONSTRAINT "PK_fiscal_emisores" PRIMARY KEY ("tenant_id"))`);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`DROP TABLE "fiscal_emisores"`);
    }
}
