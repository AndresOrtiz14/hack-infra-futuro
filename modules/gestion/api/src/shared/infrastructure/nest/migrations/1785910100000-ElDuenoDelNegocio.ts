import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * EL DUEÑO DEL NEGOCIO, MARCADO (19-10-2026).
 *
 * Cualquier administrador podía cambiarle la clave al dueño, quitarle el rol
 * de administrador y cambiar el correo del negocio, que es con el que se
 * recupera la cuenta: un empleado con rol de administrador se quedaba con el
 * negocio. `es_dueno` marca a quien lo creó, y nadie más le toca la clave, el
 * rol, el correo ni el usuario de entrada.
 *
 * En los negocios que ya existen se marca UN administrador por negocio, en
 * este orden: el que tiene el mismo correo que la ficha del negocio (lo dejó
 * ahí el alta), si no el usuario `admin` (el que crea el alta), y si no, el
 * único administrador si hay uno solo. Siempre entre los ACTIVOS: un
 * administrador desactivado ya no maneja el negocio. Si no se puede saber, no se marca a
 * nadie y todo sigue como hasta hoy: mejor nadie protegido que proteger al
 * equivocado. No borra ni cambia nada más; no hay cómo chocar con datos reales.
 */
export class ElDuenoDelNegocio1785910100000 implements MigrationInterface {
  name = 'ElDuenoDelNegocio1785910100000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "identidad_usuarios" ADD COLUMN "es_dueno" boolean NOT NULL DEFAULT false`,
    );
    await queryRunner.query(`
      WITH candidatos AS (
        SELECT u.id, u.tenant_id,
               CASE
                 WHEN u.email IS NOT NULL AND lower(u.email) = lower(c.jsonb_negocio->>'email') THEN 1
                 WHEN u.username = 'admin' THEN 2
                 WHEN (SELECT count(*) FROM identidad_usuarios o
                        WHERE o.tenant_id = u.tenant_id AND o.es_admin AND o.activo) = 1 THEN 3
                 ELSE NULL
               END AS prioridad
          FROM identidad_usuarios u
          LEFT JOIN tenancy_configuraciones c ON c.tenant_id = u.tenant_id
         -- Solo ACTIVOS (re-auditoría del 19-10): un administrador desactivado
         -- ya no trabaja ahí, y marcarlo dejaba protegido a quien no maneja el
         -- negocio.
         WHERE u.es_admin AND u.activo
      ),
      elegidos AS (
        SELECT DISTINCT ON (tenant_id) id, tenant_id, prioridad
          FROM candidatos
         WHERE prioridad IS NOT NULL
         ORDER BY tenant_id, prioridad, id
      )
      UPDATE identidad_usuarios u SET es_dueno = true
        FROM elegidos e
       WHERE u.id = e.id
         -- Con el mismo correo puede haber dos administradores: solo se marca si
         -- el que ganó es el único de su prioridad en ese negocio.
         AND (SELECT count(*) FROM candidatos x WHERE x.tenant_id = e.tenant_id AND x.prioridad = e.prioridad) = 1
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "identidad_usuarios" DROP COLUMN "es_dueno"`);
  }
}
