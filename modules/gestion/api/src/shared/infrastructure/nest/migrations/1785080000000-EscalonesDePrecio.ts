import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * La lista mayorista: 1 a 9 un precio, 10 a 49 otro, 50 o más otro.
 *
 * En `jsonb` sobre el producto y no en tabla aparte: son tres o cuatro renglones
 * que se leen siempre con su producto y nunca se consultan por su cuenta.
 */
export class EscalonesDePrecio1785080000000 implements MigrationInterface {
  name = 'EscalonesDePrecio1785080000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "catalogo_productos" ADD COLUMN IF NOT EXISTS "escalones_precio" jsonb`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "catalogo_productos" DROP COLUMN IF EXISTS "escalones_precio"`,
    );
  }
}
