import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * LA AUTORIZACIÓN DEL DESCUENTO SOBRE EL TOPE QUEDA GUARDADA (19-10-2026).
 *
 * Hasta acá la clave del administrador solo la revisaba la pantalla: el
 * servidor aceptaba cualquier descuento al crear la venta. Ahora la clave deja
 * una fila con el porcentaje que se autorizó, y la venta que pasa el tope tiene
 * que traer una vigente que alcance. Se usa UNA vez: queda atada al intento de
 * cobro que la gastó (`usada_por`), así el reintento del mismo cobro pasa y otra
 * cuenta no la puede reusar.
 *
 * Solo crea una tabla nueva: no toca datos existentes.
 */
export class LaAutorizacionDelDescuentoQuedaGuardada1785961100000 implements MigrationInterface {
  name = 'LaAutorizacionDelDescuentoQuedaGuardada1785961100000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "ventas_autorizaciones_descuento" (
        "id" uuid PRIMARY KEY,
        "tenant_id" uuid NOT NULL,
        "porcentaje" numeric(5,1) NOT NULL,
        "monto" integer NOT NULL DEFAULT 0,
        "sobre" varchar(200) NOT NULL DEFAULT '',
        "usuario_id" uuid NULL,
        "creada_en" timestamptz NOT NULL DEFAULT now(),
        "usada_por" varchar(150) NULL,
        "usada_en" timestamptz NULL
      )`);
    await queryRunner.query(
      `CREATE INDEX "IDX_ventas_autorizaciones_descuento_tenant" ON "ventas_autorizaciones_descuento" ("tenant_id", "creada_en")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE "ventas_autorizaciones_descuento"`);
  }
}
