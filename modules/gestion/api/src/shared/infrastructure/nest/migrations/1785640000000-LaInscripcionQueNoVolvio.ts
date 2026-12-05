import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * LA INSCRIPCIÓN DE TARJETA QUE NO VOLVIÓ (suscripciones).
 *
 * Guarda el token de la inscripción de tarjeta en curso y cuándo se pidió. Si
 * la vuelta del navegador no llega, la revisión de inscripciones le pregunta a
 * la pasarela con ese token cómo terminó, y completa la suscripción igual que la
 * vuelta. Lo destapó la prueba contra el sandbox de Flow el 19-09-2026: la
 * tarjeta quedó inscrita en Flow y acá la suscripción quedó pendiente para
 * siempre.
 *
 * Solo agrega dos columnas que admiten vacío: no lee ni cambia ninguna fila
 * existente, así que no puede abortar contra los datos de producción.
 */
export class LaInscripcionQueNoVolvio1785640000000 implements MigrationInterface {
  name = 'LaInscripcionQueNoVolvio1785640000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "suscripciones_suscripciones" ` +
        `ADD COLUMN "inscripcion_token" character varying(200), ` +
        `ADD COLUMN "inscripcion_pedida_el" TIMESTAMP WITH TIME ZONE`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "suscripciones_suscripciones" DROP COLUMN "inscripcion_pedida_el", DROP COLUMN "inscripcion_token"`,
    );
  }
}
