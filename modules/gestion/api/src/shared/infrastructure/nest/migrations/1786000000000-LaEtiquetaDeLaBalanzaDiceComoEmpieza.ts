import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Con cuántos dígitos fijos empieza la etiqueta de la balanza: 2 o 1.
 *
 * El mostrador leía solo `2 00012 00640 0 3` (un dígito fijo y uno de relleno
 * antes del verificador), y la mayoría de las balanzas sale de fábrica con
 * `20 00012 00640 1`. Leída con la regla vieja, esa etiqueta corre todo un
 * lugar: busca el producto 00001 y pesa 20,064 kg.
 *
 * Nace en 2, como sale de fábrica la mayoría. Pero el negocio que YA configuró
 * su balanza queda en 1, que es como la venía leyendo: si le funcionaba, su
 * balanza imprime de esa forma, y cambiársela por debajo se la rompería.
 */
export class LaEtiquetaDeLaBalanzaDiceComoEmpieza1786000000000 implements MigrationInterface {
  name = 'LaEtiquetaDeLaBalanzaDiceComoEmpieza1786000000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "tenancy_configuraciones" ADD COLUMN IF NOT EXISTS "prefijo_balanza" smallint NOT NULL DEFAULT 2`,
    );
    await queryRunner.query(
      `UPDATE "tenancy_configuraciones" SET "prefijo_balanza" = 1 WHERE "formato_balanza" IS NOT NULL`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "tenancy_configuraciones" DROP COLUMN IF EXISTS "prefijo_balanza"`,
    );
  }
}
