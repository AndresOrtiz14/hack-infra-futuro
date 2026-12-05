import { MigrationInterface, QueryRunner } from "typeorm";

/**
 * Crea las 14 tablas de módulos `soporte` (tenancy, catalogo, clientes,
 * identidad, compras) cuyas entidades ORM existían en el código desde su
 * creación pero nunca tuvieron una migración asociada — el array `entities`
 * de `AppDataSource` (usado por la CLI de TypeORM) no las listaba, así que
 * `migration:generate` jamás las había detectado. Cualquier uso real de esos
 * módulos fallaba con "relation does not exist".
 *
 * NOTA: `migration:generate` también propuso DROP/CREATE INDEX sobre 21
 * índices de tablas ya existentes (documentos_tributarios, sobres_envio,
 * inventario_*, despacho_*, tesoreria_*, notificaciones_*). Eso es puramente
 * cosmético: esas migraciones anteriores nombraron los índices a mano
 * (IDX_descriptivo) mientras los decoradores `@Index()` de las entidades no
 * traen `name`, así que TypeORM calcula un nombre hash distinto y cree que
 * hay que renombrarlos. No tocan datos ni estructura real — se eliminaron de
 * esta migración porque no correspondían a las tablas faltantes.
 */
export class SoportePersistencia1784436273096 implements MigrationInterface {
    name = 'SoportePersistencia1784436273096'

    public async up(queryRunner: QueryRunner): Promise<void> {
        // tenancy
        await queryRunner.query(`CREATE TABLE "tenancy_dominios" ("id" uuid NOT NULL, "tenant_id" uuid NOT NULL, "hostname" character varying NOT NULL, "es_principal" boolean NOT NULL DEFAULT false, CONSTRAINT "PK_fe7a6f8a314b917a3df0e4944da" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE TABLE "tenancy_tenants" ("id" uuid NOT NULL, "nombre" character varying NOT NULL, "subdominio" character varying NOT NULL, "rut" character varying(12), "rubro" character varying NOT NULL, "plan" character varying NOT NULL, "estado" character varying NOT NULL, "trial_hasta" TIMESTAMP, "fecha_creacion" TIMESTAMP NOT NULL DEFAULT now(), CONSTRAINT "UQ_39f024d7072d85b94488333f179" UNIQUE ("subdominio"), CONSTRAINT "PK_4170be6b7fae774bebcf760202f" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE TABLE "tenancy_configuraciones" ("id" uuid NOT NULL, "tenant_id" character varying NOT NULL, "rubro" character varying NOT NULL, "jsonb_terminologia" jsonb NOT NULL, "jsonb_colores" jsonb NOT NULL, "jsonb_modulos" jsonb NOT NULL, "logo" character varying, "moneda" character varying NOT NULL, CONSTRAINT "UQ_49a9245b117cca6f96d028d76c4" UNIQUE ("tenant_id"), CONSTRAINT "PK_caf37533249641e51413589c4c0" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE TABLE "tenancy_codigos_invitacion" ("id" uuid NOT NULL, "codigo" character varying NOT NULL, "usos_maximos" integer NOT NULL, "usos" integer NOT NULL, "vence_el" TIMESTAMP, "activo" boolean NOT NULL, CONSTRAINT "UQ_92a83ec91b3c9112570b8f54cb0" UNIQUE ("codigo"), CONSTRAINT "PK_5136b02fa8c0d91295db74c9213" PRIMARY KEY ("id"))`);

        // catalogo
        await queryRunner.query(`CREATE TABLE "catalogo_productos" ("id" uuid NOT NULL, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "tenant_id" uuid NOT NULL, "nombre" character varying(255) NOT NULL, "codigo" character varying(100), "unidad" character varying(50) NOT NULL DEFAULT '', "precio" integer NOT NULL, "costo" integer, "tasa_iva_default" character varying(2) NOT NULL, "stock_minimo" numeric(10,3) NOT NULL DEFAULT '0', "activo" boolean NOT NULL DEFAULT true, CONSTRAINT "PK_af57aef219a45ad6e69a173c92c" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE UNIQUE INDEX "IDX_5413c14ebe42cad083da77c5fd" ON "catalogo_productos"  ("tenant_id", "codigo") WHERE codigo IS NOT NULL`);
        await queryRunner.query(`CREATE TABLE "catalogo_precios_clientes" ("id" uuid NOT NULL, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "tenant_id" uuid NOT NULL, "producto_id" uuid NOT NULL, "cliente_id" uuid NOT NULL, "precio_override" integer NOT NULL, CONSTRAINT "PK_35991a72651f7442f73dd3da5f8" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE UNIQUE INDEX "IDX_0f725c4665ee9fb13c619b1b8a" ON "catalogo_precios_clientes"  ("tenant_id", "producto_id", "cliente_id") `);

        // clientes
        await queryRunner.query(`CREATE TABLE "clientes_clientes" ("id" uuid NOT NULL, "tenant_id" uuid NOT NULL, "nombre" character varying(255) NOT NULL, "rut" character varying(20), "razon_social" character varying(255) NOT NULL, "giro" character varying(255), "direccion" character varying(255), "comuna" character varying(255), "ciudad" character varying(255), "email" character varying(255), "telefono" character varying(50), "es_consumidor_final" boolean NOT NULL DEFAULT false, "activo" boolean NOT NULL DEFAULT true, "notas" text NOT NULL DEFAULT '', CONSTRAINT "PK_6d491ab216dbe244dfd461f391a" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE UNIQUE INDEX "IDX_d342bc2f1c9012f5a380b61138" ON "clientes_clientes"  ("tenant_id", "rut") WHERE rut IS NOT NULL`);

        // identidad
        await queryRunner.query(`CREATE TABLE "identidad_usuarios" ("id" uuid NOT NULL, "tenant_id" uuid NOT NULL, "username" character varying(30) NOT NULL, "email" character varying(255), "nombre" character varying(255) NOT NULL, "password_hash" character varying(255) NOT NULL, "es_admin" boolean NOT NULL DEFAULT false, "activo" boolean NOT NULL DEFAULT true, "modulos_permitidos" jsonb NOT NULL DEFAULT '[]', CONSTRAINT "PK_709a66016b404b28cde80774d65" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE TABLE "identidad_auditoria" ("id" uuid NOT NULL, "tenant_id" uuid NOT NULL, "usuario_id" uuid, "usuario_nombre" character varying(255), "accion" character varying(50) NOT NULL, "entidad" character varying(100) NOT NULL, "objeto_id" character varying(255), "detalle" text NOT NULL, "occurred_on" TIMESTAMP WITH TIME ZONE NOT NULL, CONSTRAINT "PK_df1c0b0df6d25227e94bf938f7e" PRIMARY KEY ("id"))`);

        // compras
        await queryRunner.query(`CREATE TABLE "compras_proveedores" ("id" uuid NOT NULL, "tenant_id" uuid NOT NULL, "nombre" character varying(255) NOT NULL, "rut" character varying(12), "telefono" character varying(50), "email" character varying(255), "notas" text, "activo" boolean NOT NULL DEFAULT true, CONSTRAINT "UQ_b8c76910f26711bfc904978ff8e" UNIQUE ("tenant_id", "rut"), CONSTRAINT "PK_1dfe62a399bdef5d60a743307ea" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE TABLE "compras_categorias_gasto" ("id" uuid NOT NULL, "tenant_id" uuid NOT NULL, "nombre" character varying(255) NOT NULL, "activa" boolean NOT NULL DEFAULT true, CONSTRAINT "UQ_cd3955a99564611349ce50cf704" UNIQUE ("tenant_id", "nombre"), CONSTRAINT "PK_141dca796da8455c63c7536c0bd" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE TABLE "compras_gastos" ("id" uuid NOT NULL, "tenant_id" uuid NOT NULL, "proveedor_id" uuid, "categoria_id" uuid NOT NULL, "descripcion" character varying(255) NOT NULL, "fecha" date NOT NULL, "monto_total" integer NOT NULL, "estado" character varying(50) NOT NULL, "cuenta_id" uuid, "medio_pago" character varying(50), CONSTRAINT "PK_3ca3e2ba019ee87e296a603f3bf" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE TABLE "compras_facturas_lineas" ("id" uuid NOT NULL, "factura_id" uuid NOT NULL, "producto_id" uuid NOT NULL, "descripcion" character varying(255) NOT NULL, "cantidad" numeric(10,2) NOT NULL, "precio_unitario" integer NOT NULL, "tasa_iva" character varying(10) NOT NULL, CONSTRAINT "PK_6c1da03fe72e59484471c9e0601" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE TABLE "compras_facturas" ("id" uuid NOT NULL, "tenant_id" uuid NOT NULL, "proveedor_id" uuid NOT NULL, "fecha" date NOT NULL, "numero_documento" character varying(255) NOT NULL, "estado" character varying(50) NOT NULL, "cuenta_id" uuid, "medio_pago" character varying(50), "neto" integer NOT NULL, "iva" integer NOT NULL, "total" integer NOT NULL, CONSTRAINT "UQ_a885dd6a6df960b05c86e92c9f9" UNIQUE ("tenant_id", "proveedor_id", "numero_documento"), CONSTRAINT "PK_856e05581a55052f3bab003ecea" PRIMARY KEY ("id"))`);

        // foreign keys entre las tablas nuevas
        await queryRunner.query(`ALTER TABLE "tenancy_dominios" ADD CONSTRAINT "FK_6ad653e5b493888d28b824c4d09" FOREIGN KEY ("tenant_id") REFERENCES "tenancy_tenants"("id") ON DELETE CASCADE ON UPDATE NO ACTION`);
        await queryRunner.query(`ALTER TABLE "compras_facturas_lineas" ADD CONSTRAINT "FK_3ec63f7df8277523a9b3b40d3fc" FOREIGN KEY ("factura_id") REFERENCES "compras_facturas"("id") ON DELETE CASCADE ON UPDATE NO ACTION`);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "compras_facturas_lineas" DROP CONSTRAINT "FK_3ec63f7df8277523a9b3b40d3fc"`);
        await queryRunner.query(`ALTER TABLE "tenancy_dominios" DROP CONSTRAINT "FK_6ad653e5b493888d28b824c4d09"`);

        await queryRunner.query(`DROP TABLE "compras_facturas"`);
        await queryRunner.query(`DROP TABLE "compras_facturas_lineas"`);
        await queryRunner.query(`DROP TABLE "compras_gastos"`);
        await queryRunner.query(`DROP TABLE "compras_categorias_gasto"`);
        await queryRunner.query(`DROP TABLE "compras_proveedores"`);

        await queryRunner.query(`DROP TABLE "identidad_auditoria"`);
        await queryRunner.query(`DROP TABLE "identidad_usuarios"`);

        await queryRunner.query(`DROP INDEX "public"."IDX_d342bc2f1c9012f5a380b61138"`);
        await queryRunner.query(`DROP TABLE "clientes_clientes"`);

        await queryRunner.query(`DROP INDEX "public"."IDX_0f725c4665ee9fb13c619b1b8a"`);
        await queryRunner.query(`DROP TABLE "catalogo_precios_clientes"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_5413c14ebe42cad083da77c5fd"`);
        await queryRunner.query(`DROP TABLE "catalogo_productos"`);

        await queryRunner.query(`DROP TABLE "tenancy_codigos_invitacion"`);
        await queryRunner.query(`DROP TABLE "tenancy_configuraciones"`);
        await queryRunner.query(`DROP TABLE "tenancy_tenants"`);
        await queryRunner.query(`DROP TABLE "tenancy_dominios"`);
    }

}
