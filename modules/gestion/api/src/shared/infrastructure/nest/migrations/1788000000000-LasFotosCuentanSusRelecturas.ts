import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * CADA FOTO DE FACTURA CUENTA CUÁNTAS VECES SE VOLVIÓ A LEER.
 *
 * "Volver a leer" no tenía tope: cada pedido son hasta tres llamadas al modelo
 * y se podía repetir sin límite sobre la misma foto. Para poder ponerle uno
 * hace falta contar, y `intentos` no sirve: guarda los pasos de la última
 * lectura, no cuántas lecturas hubo.
 *
 * Una columna nueva con valor por defecto: no toca ninguna fila que exista
 * (quedan en cero) y no bloquea la tabla.
 */
export class LasFotosCuentanSusRelecturas1788000000000 implements MigrationInterface {
  name = 'LasFotosCuentanSusRelecturas1788000000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "compras_fotos_factura" ADD COLUMN IF NOT EXISTS "relecturas" integer NOT NULL DEFAULT 0`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "compras_fotos_factura" DROP COLUMN IF EXISTS "relecturas"`);
  }
}
