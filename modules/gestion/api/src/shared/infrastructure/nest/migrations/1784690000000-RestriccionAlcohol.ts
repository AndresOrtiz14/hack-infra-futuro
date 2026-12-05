import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * La botillería no puede vender alcohol a cualquier hora.
 *
 * En Chile la Ley de Alcoholes fija una franja y cada municipalidad ajusta la
 * suya, así que la ventana es CONFIGURABLE por negocio en vez de estar quemada
 * en el código: un horario equivocado le cuesta al comerciante una multa o la
 * patente.
 *
 * Las dos columnas de la configuración van NULLABLE: `null` significa "este
 * negocio no tiene restricción", que es el caso de todos los que no venden
 * alcohol. `es_alcohol` sí lleva default `false`: un producto que nadie marcó
 * no es alcohol.
 */
export class RestriccionAlcohol1784690000000 implements MigrationInterface {
  name = 'RestriccionAlcohol1784690000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "catalogo_productos" ADD COLUMN IF NOT EXISTS "es_alcohol" boolean NOT NULL DEFAULT false`,
    );
    await queryRunner.query(
      `ALTER TABLE "tenancy_configuraciones" ADD COLUMN IF NOT EXISTS "alcohol_desde" varchar(5)`,
    );
    await queryRunner.query(
      `ALTER TABLE "tenancy_configuraciones" ADD COLUMN IF NOT EXISTS "alcohol_hasta" varchar(5)`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "tenancy_configuraciones" DROP COLUMN IF EXISTS "alcohol_hasta"`,
    );
    await queryRunner.query(
      `ALTER TABLE "tenancy_configuraciones" DROP COLUMN IF EXISTS "alcohol_desde"`,
    );
    await queryRunner.query(`ALTER TABLE "catalogo_productos" DROP COLUMN IF EXISTS "es_alcohol"`);
  }
}
