import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * EL NEGOCIO GUARDA QUÉ TÉRMINOS ACEPTÓ Y CUÁNDO (O9).
 *
 * Custodiamos el certificado digital de cada comerciante y le vamos a cobrar
 * todos los meses, y hasta ahora el registro no pedía aceptar nada. Desde esta
 * versión el alta manda la versión de los términos que la persona aceptó, y el
 * negocio la guarda con la fecha.
 *
 * Aditiva: dos columnas que aceptan nulo. Los negocios que ya existen quedan en
 * `null`, que es la verdad: no aceptaron nada, porque no se les pidió. El código
 * que corre hoy no las lee ni las escribe, así que la ventana entre la
 * migración y el código nuevo no rompe nada.
 */
export class ElNegocioAceptaLosTerminos1785550000000 implements MigrationInterface {
  name = 'ElNegocioAceptaLosTerminos1785550000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "tenancy_tenants"
         ADD COLUMN IF NOT EXISTS "terminos_version" character varying(40),
         ADD COLUMN IF NOT EXISTS "terminos_aceptados_el" TIMESTAMP WITH TIME ZONE`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "tenancy_tenants"
         DROP COLUMN IF EXISTS "terminos_aceptados_el",
         DROP COLUMN IF EXISTS "terminos_version"`,
    );
  }
}
