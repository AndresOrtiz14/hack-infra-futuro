import { MigrationInterface, QueryRunner } from "typeorm";

export class InitSchema1783963860548 implements MigrationInterface {
    name = 'InitSchema1783963860548'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`CREATE TABLE "comprobantes_venta" ("id" uuid NOT NULL, "tenant_id" character varying(100) NOT NULL, "tipo_documento" character varying(10) NOT NULL, "cliente_id" uuid NOT NULL, "fecha" TIMESTAMP WITH TIME ZONE NOT NULL, "estado" character varying(15) NOT NULL, "numero" integer, "forma_pago" character varying(15) NOT NULL, "receptor" jsonb, CONSTRAINT "PK_f0368ea5449c7205c61dc2b8f83" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE INDEX "IDX_a4c91ccb7acfb91bd36f5af5bc" ON "comprobantes_venta"  ("tenant_id") `);
        await queryRunner.query(`CREATE TABLE "notas_credito" ("id" uuid NOT NULL, "tenant_id" character varying(100) NOT NULL, "comprobante_id" uuid NOT NULL, "motivo" text NOT NULL, "tipo_correccion" character varying(20) NOT NULL, "fecha" TIMESTAMP WITH TIME ZONE NOT NULL, "estado" character varying(15) NOT NULL, "numero" integer, CONSTRAINT "PK_b2b891a43e393bd403209578ced" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE INDEX "IDX_6ed4fb57f59c3128beb39408c2" ON "notas_credito"  ("comprobante_id") `);
        await queryRunner.query(`CREATE INDEX "IDX_9e4ce74a5be3bd136856694204" ON "notas_credito"  ("tenant_id") `);
        await queryRunner.query(`CREATE TABLE "notas_debito" ("id" uuid NOT NULL, "tenant_id" character varying(100) NOT NULL, "comprobante_id" uuid NOT NULL, "motivo" text NOT NULL, "tipo_correccion" character varying(20) NOT NULL, "fecha" TIMESTAMP WITH TIME ZONE NOT NULL, "estado" character varying(15) NOT NULL, "numero" integer, CONSTRAINT "PK_2cc5ed4059033e266865bc77a24" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE INDEX "IDX_2800477a965ff1d353df74816e" ON "notas_debito"  ("comprobante_id") `);
        await queryRunner.query(`CREATE INDEX "IDX_63cece7c709bc6b83e48ae7bb7" ON "notas_debito"  ("tenant_id") `);
        await queryRunner.query(`CREATE TABLE "lineas_venta" ("id" uuid NOT NULL, "documento_id" uuid NOT NULL, "documento_tipo" character varying(20) NOT NULL, "producto_id" uuid, "descripcion" text NOT NULL, "cantidad" numeric(14,3) NOT NULL, "unidad_medida" character varying(20) NOT NULL, "precio_unitario" integer NOT NULL, "tasa_iva" character varying(4) NOT NULL, CONSTRAINT "PK_aa9f1d648bb8e8d64f7ee30decc" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE INDEX "IDX_bb9391a71220b45d4303aacd3f" ON "lineas_venta"  ("documento_id") `);
        await queryRunner.query(`CREATE TABLE "documentos_tributarios" ("id" uuid NOT NULL, "tenant_id" character varying(100) NOT NULL, "tipo_dte" integer NOT NULL, "documento_origen_id" uuid NOT NULL, "estado" character varying(25) NOT NULL, "folio" integer, "track_id" character varying, "datos_origen" jsonb NOT NULL, CONSTRAINT "PK_f97d97b8723d6ae5d0f9791ff4f" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE INDEX "IDX_046533d07becb84f2001df87ad" ON "documentos_tributarios"  ("documento_origen_id") `);
        await queryRunner.query(`CREATE INDEX "IDX_eb390832d8fb4ee9d3f870ed9b" ON "documentos_tributarios"  ("tenant_id") `);
        await queryRunner.query(`CREATE TABLE "cafs" ("id" uuid NOT NULL, "tenant_id" character varying(100) NOT NULL, "tipo_dte" integer NOT NULL, "rango_desde" integer NOT NULL, "rango_hasta" integer NOT NULL, "archivo_xml" text NOT NULL, "fecha_autorizacion" TIMESTAMP WITH TIME ZONE NOT NULL, "ultimo_folio_asignado" integer, "ultimo_nivel_notificado" integer, CONSTRAINT "PK_e035907e861fc2dbd21053c1444" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE INDEX "IDX_c38fdae032e0324f4f6e8efa42" ON "cafs"  ("tipo_dte") `);
        await queryRunner.query(`CREATE INDEX "IDX_63db73a481a1b58b73647b1c19" ON "cafs"  ("tenant_id") `);
        await queryRunner.query(`CREATE TABLE "certificados_digitales" ("id" uuid NOT NULL, "tenant_id" character varying(100) NOT NULL, "rut_contribuyente" character varying(12) NOT NULL, "not_valid_after" TIMESTAMP WITH TIME ZONE NOT NULL, "serie" character varying(100) NOT NULL, CONSTRAINT "PK_cb275566af681a5f2f6f71f1a29" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE INDEX "IDX_5e0e710f52f0d20b3023cbe163" ON "certificados_digitales"  ("tenant_id") `);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`DROP INDEX "public"."IDX_5e0e710f52f0d20b3023cbe163"`);
        await queryRunner.query(`DROP TABLE "certificados_digitales"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_63db73a481a1b58b73647b1c19"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_c38fdae032e0324f4f6e8efa42"`);
        await queryRunner.query(`DROP TABLE "cafs"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_eb390832d8fb4ee9d3f870ed9b"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_046533d07becb84f2001df87ad"`);
        await queryRunner.query(`DROP TABLE "documentos_tributarios"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_bb9391a71220b45d4303aacd3f"`);
        await queryRunner.query(`DROP TABLE "lineas_venta"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_63cece7c709bc6b83e48ae7bb7"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_2800477a965ff1d353df74816e"`);
        await queryRunner.query(`DROP TABLE "notas_debito"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_9e4ce74a5be3bd136856694204"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_6ed4fb57f59c3128beb39408c2"`);
        await queryRunner.query(`DROP TABLE "notas_credito"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_a4c91ccb7acfb91bd36f5af5bc"`);
        await queryRunner.query(`DROP TABLE "comprobantes_venta"`);
    }

}
