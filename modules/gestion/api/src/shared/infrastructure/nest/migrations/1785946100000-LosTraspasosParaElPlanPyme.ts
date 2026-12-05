import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * ENCIENDE "TRASPASO ENTRE LOCALES" A LOS NEGOCIOS PYME QUE LLEVAN STOCK.
 *
 * Al dar de alta un negocio Pyme con stock el módulo nace encendido
 * (`modulosIniciales`, junto a merma y vencimientos). Esto hace lo mismo con
 * los que ya existen, para que el día que abran su segundo local lo
 * encuentren puesto. Con un solo local abierto la pantalla no aparece, así
 * que encenderlo no le cambia nada a nadie hoy (al 18-10 los cuatro negocios
 * de producción tienen un local).
 *
 * Solo agrega la clave donde falta; no aborta con ningún dato. `down` la saca.
 * El `::text` es por la mezcla de tipos de siempre: `tenancy_tenants.id` es
 * uuid y `tenancy_configuraciones.tenant_id` fue texto en algún momento; se comparan los dos como texto.
 */
export class LosTraspasosParaElPlanPyme1785946100000 implements MigrationInterface {
  name = 'LosTraspasosParaElPlanPyme1785946100000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      UPDATE "tenancy_configuraciones" c
         SET "jsonb_modulos_activos" = c."jsonb_modulos_activos" || '["traspasos"]'::jsonb
       WHERE c."jsonb_modulos_activos" IS NOT NULL
         AND c."jsonb_modulos_activos" ? 'inventario'
         AND NOT (c."jsonb_modulos_activos" ? 'traspasos')
         AND EXISTS (
               SELECT 1 FROM "tenancy_tenants" t
                WHERE t."id"::text = c."tenant_id"::text AND t."plan" IN ('pyme', 'pro')
             )
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      UPDATE "tenancy_configuraciones" c
         SET "jsonb_modulos_activos" = (
               SELECT COALESCE(jsonb_agg(clave), '[]'::jsonb)
                 FROM jsonb_array_elements_text(c."jsonb_modulos_activos") AS clave
                WHERE clave <> 'traspasos'
             )
       WHERE c."jsonb_modulos_activos" ? 'traspasos'
    `);
  }
}
