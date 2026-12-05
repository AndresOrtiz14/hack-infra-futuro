import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * EL TRASPASO ENTRE LOCALES (punto 4b, 19-10-2026): mercadería que sale de un
 * local del negocio y entra en otro.
 *
 * Dos tablas nuevas y vacías, sin relleno: no hay traspasos de antes. No
 * puede chocar con datos reales.
 *
 * - `inventario_traspasos`: número correlativo POR NEGOCIO (el "N°" de la guía
 *   interna), origen, destino, estado, quién y cuándo en cada paso, la clave
 *   para no duplicar el doble toque y `guia_dte_id` para el punto 5.
 * - `inventario_traspasos_lineas`: lo enviado, lo recibido y el costo copiado
 *   al enviar.
 */
export class ElTraspasoEntreLocales1785946000000 implements MigrationInterface {
  name = 'ElTraspasoEntreLocales1785946000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "inventario_traspasos" (
        "id" uuid NOT NULL,
        "tenant_id" uuid NOT NULL,
        "numero" integer NOT NULL,
        "origen_id" uuid NOT NULL,
        "destino_id" uuid NOT NULL,
        "estado" varchar(30) NOT NULL,
        "nota" varchar(500),
        "creado_por" uuid,
        "creado_el" timestamptz NOT NULL,
        "enviado_por" uuid,
        "enviado_el" timestamptz,
        "recibido_por" uuid,
        "recibido_el" timestamptz,
        "anulado_por" uuid,
        "anulado_el" timestamptz,
        "clave_idempotencia" varchar(100),
        "guia_dte_id" uuid,
        CONSTRAINT "PK_inventario_traspasos" PRIMARY KEY ("id"),
        CONSTRAINT "CHK_inventario_traspasos_locales" CHECK ("origen_id" <> "destino_id")
      )
    `);
    await queryRunner.query(
      `CREATE UNIQUE INDEX IF NOT EXISTS "UQ_inventario_traspasos_numero" ON "inventario_traspasos" ("tenant_id", "numero")`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX IF NOT EXISTS "UQ_inventario_traspasos_clave" ON "inventario_traspasos" ("tenant_id", "clave_idempotencia") WHERE "clave_idempotencia" IS NOT NULL`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_inventario_traspasos_estado" ON "inventario_traspasos" ("tenant_id", "estado")`,
    );
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "inventario_traspasos_lineas" (
        "id" uuid NOT NULL,
        "traspaso_id" uuid NOT NULL,
        "tenant_id" uuid NOT NULL,
        "numero_linea" integer NOT NULL,
        "producto_id" uuid NOT NULL,
        "descripcion" varchar(255) NOT NULL,
        "unidad" varchar(30) NOT NULL,
        "enviada" numeric(14,3) NOT NULL,
        "recibida" numeric(14,3),
        "costo_unitario" integer,
        CONSTRAINT "PK_inventario_traspasos_lineas" PRIMARY KEY ("id"),
        CONSTRAINT "FK_inventario_traspasos_lineas_traspaso" FOREIGN KEY ("traspaso_id")
          REFERENCES "inventario_traspasos" ("id") ON DELETE CASCADE
      )
    `);
    await queryRunner.query(
      `CREATE UNIQUE INDEX IF NOT EXISTS "UQ_inventario_traspasos_lineas_numero" ON "inventario_traspasos_lineas" ("traspaso_id", "numero_linea")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS "inventario_traspasos_lineas"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "inventario_traspasos"`);
  }
}
