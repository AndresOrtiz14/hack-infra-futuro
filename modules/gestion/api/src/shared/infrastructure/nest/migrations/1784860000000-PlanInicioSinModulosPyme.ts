import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Le saca al plan Inicio los módulos que son de Pyme.
 *
 * POR QUÉ: el plan Inicio es un punto de venta para facturar y boletear, y nada
 * más. Pero `ModulosPorCatalogo1784660000000` rellenó la lista de TODOS los
 * negocios con las mismas claves —incluidas `reportes`, `libro_iva` y
 * `auditoria`, que son Pyme— sin mirar qué plan tenía cada uno. Así que la fuga
 * no estaba solo en el código: quedó escrita en los datos.
 *
 * El techo del plan ya se hace valer en los dos caminos que escriben
 * (`DefinirModulosUseCase` al guardar desde Configuración, y `modulosIniciales`
 * al dar de alta), pero ninguno de los dos toca a un negocio que ya existe y no
 * volvió a tocar sus módulos. Esto lo corrige de una vez.
 *
 * La lista va hardcodeada a propósito: una migración es una foto de un momento,
 * y leerla del catálogo haría que correr la misma migración en dos fechas
 * distintas diera resultados distintos.
 *
 * NO tiene `down` real: devolverles módulos Pyme a un plan que no los incluye
 * sería reponer el error. Bajar la migración deja los datos como quedaron, que
 * es el estado correcto según el catálogo.
 *
 * El `::text` del join no es cosmético: `tenancy_tenants.id` es uuid y
 * `tenancy_configuraciones.tenant_id` es varchar (la misma mezcla que ya
 * aparece en el resto del esquema), y sin el cast Postgres rechaza la
 * comparación.
 */
export class PlanInicioSinModulosPyme1784860000000 implements MigrationInterface {
  name = 'PlanInicioSinModulosPyme1784860000000';

  /** Todo lo que en el catálogo pide `planMinimo: 'pyme'` al 3-ago-2026. */
  private static readonly DE_PYME = [
    'dashboard_avanzado',
    'reportes',
    'libro_iva',
    'auditoria',
    'merma',
    'precio_dia',
    'produccion',
    'fraccionamiento',
    'restriccion_alcohol',
    'venta_por_pack',
    'envases_retornables',
    'pedidos',
    'rutas',
    'salon',
    'carta',
    'cocina',
    'recetas',
    'propina',
  ];

  public async up(queryRunner: QueryRunner): Promise<void> {
    const dePyme = PlanInicioSinModulosPyme1784860000000.DE_PYME;
    await queryRunner.query(
      `
      UPDATE "tenancy_configuraciones" c
         SET "jsonb_modulos_activos" = (
               SELECT COALESCE(jsonb_agg(clave), '[]'::jsonb)
                 FROM jsonb_array_elements_text(c."jsonb_modulos_activos") AS clave
                WHERE clave <> ALL ($1::text[])
             )
       WHERE c."jsonb_modulos_activos" IS NOT NULL
         AND EXISTS (
               SELECT 1 FROM "tenancy_tenants" t
                WHERE t."id"::text = c."tenant_id" AND t."plan" = 'inicio'
             )
      `,
      [dePyme],
    );

    // Y las banderas viejas quedan coherentes con la lista, que es de donde se
    // derivan: si `produccion` se fue, `usaProduccion` no puede seguir en true.
    await queryRunner.query(`
      UPDATE "tenancy_configuraciones" c
         SET "jsonb_modulos" = jsonb_set(
               c."jsonb_modulos", '{usaProduccion}',
               to_jsonb(c."jsonb_modulos_activos" ? 'produccion')
             )
       WHERE c."jsonb_modulos_activos" IS NOT NULL
         AND EXISTS (
               SELECT 1 FROM "tenancy_tenants" t
                WHERE t."id"::text = c."tenant_id" AND t."plan" = 'inicio'
             )
    `);
  }

  public async down(): Promise<void> {
    // Ver el comentario de arriba: no se reponen módulos que el plan no cubre.
  }
}
