import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Los datos del local que van en el ticket que se le entrega al cliente.
 *
 * El ticket salía con el nombre de la empresa y nada más: el cliente que quería
 * cambiar algo no tenía a dónde llamar ni sabía en qué local había comprado. No
 * son los datos fiscales del emisor (esos viven en `fiscal` y solo los tiene
 * quien emite al SII); son el nombre con que se conoce el negocio, su dirección
 * y su teléfono, que cualquier comercio necesita imprimir emita o no al SII.
 *
 * jsonb y no cuatro columnas: es un bloque que se lee y se escribe entero, no
 * se consulta por sus partes, y así agregar un dato más al pie del ticket no
 * necesita otra migración.
 */
export class DatosNegocioTicket1784590000000 implements MigrationInterface {
  name = 'DatosNegocioTicket1784590000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "tenancy_configuraciones" ADD COLUMN IF NOT EXISTS "jsonb_negocio" jsonb NOT NULL DEFAULT '{}'::jsonb`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "tenancy_configuraciones" DROP COLUMN IF EXISTS "jsonb_negocio"`,
    );
  }
}
