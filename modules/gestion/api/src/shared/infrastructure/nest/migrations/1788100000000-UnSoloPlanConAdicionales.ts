import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * UN SOLO PLAN, CON ADICIONALES (08-11-2026).
 *
 * Todos los negocios en Pyme pasan al plan único (código `inicio`) y nadie
 * pierde nada: conservan sus módulos y su gente. El que hoy tiene más personas
 * que las que da el plan las sigue teniendo; solo no puede crear más.
 *
 * La bitácora no se apaga y antes venía solo con Pyme: se les enciende a los
 * que tenían su lista de módulos sin ella.
 *
 * No hay vuelta para el plan: una vez juntos no se sabe quién estaba en Pyme.
 */
export class UnSoloPlanConAdicionales1788100000000 implements MigrationInterface {
  name = 'UnSoloPlanConAdicionales1788100000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE tenancy_tenants
        ADD COLUMN sucursales_adicionales int NOT NULL DEFAULT 0,
        ADD COLUMN usuarios_adicionales int NOT NULL DEFAULT 0,
        ADD COLUMN packs_de_usuarios int NOT NULL DEFAULT 0
    `);
    await queryRunner.query(`UPDATE tenancy_tenants SET plan = 'inicio' WHERE plan = 'pyme'`);
    await queryRunner.query(`UPDATE suscripciones_suscripciones SET plan = 'inicio' WHERE plan = 'pyme'`);
    await queryRunner.query(`
      UPDATE tenancy_configuraciones
         SET jsonb_modulos_activos = jsonb_modulos_activos || '["auditoria"]'::jsonb
       WHERE jsonb_modulos_activos IS NOT NULL
         AND NOT jsonb_modulos_activos ? 'auditoria'
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE tenancy_tenants
        DROP COLUMN sucursales_adicionales,
        DROP COLUMN usuarios_adicionales,
        DROP COLUMN packs_de_usuarios
    `);
  }
}
