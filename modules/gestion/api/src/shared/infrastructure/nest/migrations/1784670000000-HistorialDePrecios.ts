import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Cada cambio de precio deja rastro.
 *
 * POR QUÉ: el verdulero y el panadero re-precian todos los días según lo que
 * pagaron esa mañana en el mercado, y para decidir el precio de hoy necesitan
 * ver el de ayer. Hasta acá el precio anterior se perdía: el agregado lo
 * pisaba y solo quedaba dentro del payload de un evento del outbox, que es
 * infraestructura de entrega y no un lugar del que consultar.
 *
 * Lo llena un handler de `producto.precio-actualizado`, o sea que se registra
 * SOLO cuando el precio cambió de verdad (el agregado no publica el evento si
 * el precio es el mismo). Guardar filas iguales llenaría el historial de ruido.
 */
export class HistorialDePrecios1784670000000 implements MigrationInterface {
  name = 'HistorialDePrecios1784670000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "catalogo_historial_precios" (
        "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "tenant_id" uuid NOT NULL,
        "producto_id" uuid NOT NULL,
        "precio_anterior" integer NOT NULL,
        "precio_nuevo" integer NOT NULL,
        "fecha" timestamptz NOT NULL DEFAULT now()
      )
    `);
    // La consulta que importa es "el último precio de este producto", y la de
    // la pantalla es "los últimos cambios del negocio": las dos ordenan por
    // fecha descendente.
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_historial_precios_producto"
         ON "catalogo_historial_precios" ("tenant_id", "producto_id", "fecha" DESC)`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS "catalogo_historial_precios"`);
  }
}
