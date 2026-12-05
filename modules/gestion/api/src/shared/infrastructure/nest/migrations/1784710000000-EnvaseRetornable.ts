import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * El envase retornable de la botillería.
 *
 * El cliente que no trae un casco vacío paga una garantía por el envase, y la
 * recupera cuando lo devuelve. NO es parte del precio de la bebida: va como
 * línea aparte del documento, porque el cliente tiene que ver cuánto de lo que
 * pagó le van a devolver.
 *
 * `null` = este producto no tiene envase retornable, que es el caso de casi
 * todos.
 */
export class EnvaseRetornable1784710000000 implements MigrationInterface {
  name = 'EnvaseRetornable1784710000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "catalogo_productos" ADD COLUMN IF NOT EXISTS "deposito_envase" integer`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "catalogo_productos" DROP COLUMN IF EXISTS "deposito_envase"`,
    );
  }
}
