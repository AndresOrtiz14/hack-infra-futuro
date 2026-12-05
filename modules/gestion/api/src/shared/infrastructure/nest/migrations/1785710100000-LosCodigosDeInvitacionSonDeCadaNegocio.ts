import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * LOS CÓDIGOS DE INVITACIÓN SON DE CADA NEGOCIO.
 *
 * `tenancy_codigos_invitacion` no tenía negocio: el código se buscaba solo por
 * su texto, en toda la base. Cualquier usuario con Configuración, en cualquier
 * negocio, podía desactivar o gastar los códigos de otro con solo adivinar el
 * texto (que es una palabra elegida por una persona, como "BIENVENIDA").
 *
 * 1. Gana `tenant_id`. Admite vacío porque las filas que ya existían no tienen
 *    de quién ser: quedan invisibles para todos, que es lo seguro. En
 *    producción no había ninguna al momento de escribir esto.
 * 2. El código deja de ser único en toda la base y pasa a ser único POR
 *    NEGOCIO: dos negocios pueden tener cada uno su "BIENVENIDA" sin enterarse
 *    del otro. Con la unicidad global, el segundo recibía un error que le
 *    revelaba que el código existía en otra parte.
 */
export class LosCodigosDeInvitacionSonDeCadaNegocio1785710100000 implements MigrationInterface {
  name = 'LosCodigosDeInvitacionSonDeCadaNegocio1785710100000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "tenancy_codigos_invitacion" ADD COLUMN IF NOT EXISTS "tenant_id" uuid`);
    await queryRunner.query(
      `ALTER TABLE "tenancy_codigos_invitacion" DROP CONSTRAINT IF EXISTS "UQ_92a83ec91b3c9112570b8f54cb0"`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX IF NOT EXISTS "UQ_tenancy_codigos_invitacion_tenant_codigo"
         ON "tenancy_codigos_invitacion" ("tenant_id", "codigo")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // Volver a la unicidad global no se puede si dos negocios ya usan el mismo
    // código: se aborta en vez de borrar el de alguno.
    const repetidos = (await queryRunner.query(
      `SELECT "codigo" FROM "tenancy_codigos_invitacion" GROUP BY "codigo" HAVING count(*) > 1`,
    )) as Array<{ codigo: string }>;
    if (repetidos.length > 0) {
      throw new Error(
        `LosCodigosDeInvitacionSonDeCadaNegocio: ${repetidos.length} código(s) de invitación están en más de un negocio; ` +
          'no se puede volver a la unicidad global sin borrar alguno.',
      );
    }
    await queryRunner.query(`DROP INDEX IF EXISTS "UQ_tenancy_codigos_invitacion_tenant_codigo"`);
    await queryRunner.query(
      `ALTER TABLE "tenancy_codigos_invitacion" ADD CONSTRAINT "UQ_92a83ec91b3c9112570b8f54cb0" UNIQUE ("codigo")`,
    );
    await queryRunner.query(`ALTER TABLE "tenancy_codigos_invitacion" DROP COLUMN IF EXISTS "tenant_id"`);
  }
}
