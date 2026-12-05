import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Los módulos del negocio pasan a ser una LISTA, no cuatro booleanos fijos.
 *
 * POR QUÉ: hasta acá `jsonb_modulos` tenía cuatro campos (`stockActivo`,
 * `usaRemitos`, `usaProduccion`, `emiteConSii`), así que agregar un módulo
 * nuevo obligaba a tocar el dominio, una migración y el front. Con la lista, un
 * módulo nuevo es una entrada en el catálogo (`shared/domain/catalogo-modulos`)
 * y nada más.
 *
 * La columna queda NULLABLE y se rellena derivándola de los flags viejos: sin
 * eso, cada negocio que ya venía andando abriría el sistema con todo apagado.
 * Los cuatro flags NO se borran: los sigue leyendo despacho y el front, y ahora
 * el agregado los mantiene sincronizados con la lista.
 */
export class ModulosPorCatalogo1784660000000 implements MigrationInterface {
  name = 'ModulosPorCatalogo1784660000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "tenancy_configuraciones" ADD COLUMN IF NOT EXISTS "jsonb_modulos_activos" jsonb`,
    );
    // El núcleo lo tenía cualquiera; stock, guías y SII salían de los flags.
    await queryRunner.query(`
      UPDATE "tenancy_configuraciones"
         SET "jsonb_modulos_activos" = (
               to_jsonb(ARRAY['dashboard','ventas','clientes','tesoreria','gastos',
                              'notas_credito','notas_debito','cuenta_corriente',
                              'reportes','libro_iva','auditoria','config'])
               || CASE WHEN ("jsonb_modulos"->>'stockActivo')::boolean
                       THEN to_jsonb(ARRAY['inventario']) ELSE '[]'::jsonb END
               || CASE WHEN ("jsonb_modulos"->>'usaRemitos')::boolean
                       THEN to_jsonb(ARRAY['remitos']) ELSE '[]'::jsonb END
               || CASE WHEN ("jsonb_modulos"->>'emiteConSii')::boolean
                       THEN to_jsonb(ARRAY['fiscal']) ELSE '[]'::jsonb END
             )
       WHERE "jsonb_modulos_activos" IS NULL
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "tenancy_configuraciones" DROP COLUMN IF EXISTS "jsonb_modulos_activos"`,
    );
  }
}
