import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * LO QUE EL CLIENTE NO SE QUEDÓ.
 *
 * En el reparto de pan la entrega es parcial la mitad de las veces: salieron
 * 200 marraquetas, el almacén se queda con 170 y devuelve 30. Con una parada
 * que solo podía estar "entregada" o "rechazada", esas 30 se facturaban igual y
 * el panadero las descubría al cuadrar a fin de mes.
 */
export class EntregaParcial1785020000000 implements MigrationInterface {
  name = 'EntregaParcial1785020000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "despacho_rutas_paradas" ADD COLUMN IF NOT EXISTS "devoluciones" jsonb`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "despacho_rutas_paradas" DROP COLUMN IF EXISTS "devoluciones"`,
    );
  }
}
