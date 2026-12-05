import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * La marca, para saber cuál se mueve y cuál está parada.
 *
 * La botillería vive de tener las veinte marcas, y el aviso de stock mínimo no
 * sirve para eso: avisa cuando ya no queda, no cuando una marca lleva un mes
 * ocupando góndola y plata sin venderse.
 */
export class MarcaDelProducto1784960000000 implements MigrationInterface {
  name = 'MarcaDelProducto1784960000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "catalogo_productos" ADD COLUMN IF NOT EXISTS "marca" varchar(80)`,
    );
    // La consulta de rotación agrupa por marca dentro del tenant.
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_productos_marca"
         ON "catalogo_productos" ("tenant_id", "marca")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "catalogo_productos" DROP COLUMN IF EXISTS "marca"`);
  }
}
