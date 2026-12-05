import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Los cajones que le debo a la feria.
 *
 * Es el caso INVERSO al envase retornable de la botillería: allá el negocio le
 * cobra el casco al cliente, acá el puesto le deja los cajones al verdulero y
 * se los reclama. Cada fila es un viaje: lo que trajo y lo que devolvió.
 *
 * NO va por local ni por período: un cajón dejado en marzo sigue afuera en
 * agosto, y el puesto reclama por el total.
 */
export class EnvasesDelProveedor1785070000000 implements MigrationInterface {
  name = 'EnvasesDelProveedor1785070000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE IF NOT EXISTS "compras_envases_proveedor" (
        "id" uuid PRIMARY KEY,
        "tenant_id" uuid NOT NULL,
        "proveedor_id" uuid NOT NULL,
        "fecha" date NOT NULL,
        "recibidos" integer NOT NULL DEFAULT 0,
        "devueltos" integer NOT NULL DEFAULT 0,
        "nota" text
      )`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_envases_proveedor"
         ON "compras_envases_proveedor" ("tenant_id", "proveedor_id")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS "compras_envases_proveedor"`);
  }
}
