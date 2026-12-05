import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * "Una torta para el sábado, te dejo la seña".
 *
 * Es el margen de la panadería y no existía. Sin esto el encargo vive en un
 * cuaderno al lado de la caja: se pierde el pedido, se olvida la fecha, y la
 * seña —que es plata real que entró— no aparece en ningún arqueo, así que el
 * cierre del día nunca cuadra los sábados.
 */
export class EncargosConSenia1785030000000 implements MigrationInterface {
  name = 'EncargosConSenia1785030000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "ventas_encargos" (
        "id" uuid PRIMARY KEY,
        "tenant_id" varchar(100) NOT NULL,
        "sucursal_id" uuid NOT NULL,
        "cliente_id" uuid NOT NULL,
        "fecha_retiro" date NOT NULL,
        "items" jsonb NOT NULL,
        "senia" integer NOT NULL DEFAULT 0,
        "estado" varchar(12) NOT NULL DEFAULT 'pendiente',
        "notas" text,
        "documento_id" uuid
      )
    `);
    // La consulta de todos los días es "qué tengo que tener listo": tenant,
    // local y los que siguen abiertos.
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_encargos_pendientes"
         ON "ventas_encargos" ("tenant_id", "sucursal_id", "estado")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS "ventas_encargos"`);
  }
}
