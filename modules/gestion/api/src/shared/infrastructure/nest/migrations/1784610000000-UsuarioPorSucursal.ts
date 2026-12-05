import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * A qué local pertenece cada usuario.
 *
 * El vendedor opera en SU local: no elige, no ve los otros. El admin no tiene
 * local fijo (`NULL`) y por eso puede cambiar de sucursal o mirar el
 * consolidado. Es la dimensión nueva de los roles que pide `PLAN-PRODUCTO.md`
 * §6.
 *
 * Nullable y sin default a propósito: `NULL` significa "todos los locales", que
 * es exactamente lo que era cada usuario hasta hoy, cuando había un solo local.
 * Así ningún usuario existente pierde acceso a nada con esta migración, y el
 * dueño va asignando locales a medida que abre sucursales.
 *
 * Sin FK a `tenancy_sucursales`: la referencia cruza módulos (identidad →
 * tenancy) y el resto del esquema tampoco las declara entre bounded contexts.
 */
export class UsuarioPorSucursal1784610000000 implements MigrationInterface {
  name = 'UsuarioPorSucursal1784610000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "identidad_usuarios" ADD COLUMN IF NOT EXISTS "sucursal_id" uuid`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "identidad_usuarios" DROP COLUMN IF EXISTS "sucursal_id"`,
    );
  }
}
