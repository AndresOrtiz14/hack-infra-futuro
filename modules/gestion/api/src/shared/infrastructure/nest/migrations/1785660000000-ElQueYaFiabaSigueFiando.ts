import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * EL QUE YA FIABA DESDE EL MOSTRADOR SIGUE FIANDO, Y AHORA VE LA DEUDA.
 *
 * Hasta acá el botón "Fiado" del punto de venta le aparecía a cualquiera que
 * pudiera vender, tuviera o no el permiso de Fiado (`cuenta_corriente`). El que
 * no lo tenía fiaba a ciegas: la deuda quedaba anotada, pero la lista de
 * deudores le contestaba 403 y el aviso de "ya te debe $84.000" le llegaba
 * vacío. El front deja de ofrecerle el botón al que no tiene el permiso, y eso
 * está bien, pero hecho solo le sacaba el fiado de un día para otro, sin aviso,
 * a la persona que lo usa todos los días en el mostrador.
 *
 * Por eso, antes de que el botón se esconda, se le da el permiso de Fiado a
 * quien ya fiaba: usuario activo, que no es admin, que tiene Ventas, que no
 * tiene Fiado, y que hizo al menos una venta a crédito (`forma_pago = 'credito'`,
 * que es como sale una venta fiada). Con eso sigue fiando igual que ayer, y
 * además ve cuánto debe el cliente antes de fiarle. Al que nunca fió no se le
 * da nada: no pierde un botón que no usaba.
 *
 * QUEDA ANOTADO A QUIÉN SE LE DIO, en `identidad_fiado_por_costumbre`, por dos
 * motivos. Uno: la pantalla de Usuarios se lo cuenta al dueño ("a Juan le dimos
 * Fiado porque ya fiaba"), y el dueño decide si se lo deja. El permiso lo sigue
 * manejando él, como cualquier otro. Dos: el `down()` puede deshacer justo lo
 * que hizo esta migración y nada más.
 *
 * No aborta con ningún dato: no hay duplicados posibles (la llave es el
 * usuario) y el UPDATE solo agrega una clave que no estaba.
 */
export class ElQueYaFiabaSigueFiando1785660000000 implements MigrationInterface {
  name = 'ElQueYaFiabaSigueFiando1785660000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "identidad_fiado_por_costumbre" (
        "usuario_id" uuid NOT NULL,
        "tenant_id" uuid NOT NULL,
        "otorgado_el" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_identidad_fiado_por_costumbre" PRIMARY KEY ("usuario_id")
      )
    `);
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_identidad_fiado_por_costumbre_tenant" ON "identidad_fiado_por_costumbre" ("tenant_id")`,
    );

    // Quién fiaba sin el permiso. La venta se cruza por tenant Y por usuario:
    // el id del usuario es único, pero así la consulta no depende de eso.
    await queryRunner.query(`
      INSERT INTO "identidad_fiado_por_costumbre" ("usuario_id", "tenant_id")
      SELECT u."id", u."tenant_id"
        FROM "identidad_usuarios" u
       WHERE u."es_admin" = false
         AND u."activo" = true
         AND u."modulos_permitidos" @> '["ventas"]'::jsonb
         AND NOT (u."modulos_permitidos" @> '["cuenta_corriente"]'::jsonb)
         AND EXISTS (
               SELECT 1
                 FROM "comprobantes_venta" v
                WHERE v."tenant_id" = u."tenant_id"
                  AND v."usuario_id" = u."id"
                  AND v."forma_pago" = 'credito'
             )
      ON CONFLICT ("usuario_id") DO NOTHING
    `);

    await queryRunner.query(`
      UPDATE "identidad_usuarios" u
         SET "modulos_permitidos" = u."modulos_permitidos" || '["cuenta_corriente"]'::jsonb
        FROM "identidad_fiado_por_costumbre" f
       WHERE f."usuario_id" = u."id"
         AND NOT (u."modulos_permitidos" @> '["cuenta_corriente"]'::jsonb)
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // Solo a los que se lo dio esta migración. Si el dueño se lo sacó y se lo
    // volvió a dar, se pierde igual: no hay forma de distinguirlo, y un down()
    // es para volver atrás un despliegue, no para el día a día.
    await queryRunner.query(`
      UPDATE "identidad_usuarios" u
         SET "modulos_permitidos" = u."modulos_permitidos" - 'cuenta_corriente'
        FROM "identidad_fiado_por_costumbre" f
       WHERE f."usuario_id" = u."id"
    `);
    await queryRunner.query(`DROP TABLE IF EXISTS "identidad_fiado_por_costumbre"`);
  }
}
