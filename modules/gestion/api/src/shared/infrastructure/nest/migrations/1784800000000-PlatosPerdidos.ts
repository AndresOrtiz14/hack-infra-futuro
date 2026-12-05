import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Los platos que salieron de la cocina y no se cobraron.
 *
 * Se cae una bandeja, el bife sale mal, el cliente se queja y va por la casa.
 * Pasa todos los días y hasta ahora desaparecía sin rastro: la línea se
 * borraba de la comanda y nadie podía preguntar después cuánta plata se fue en
 * platos rehechos.
 *
 * NO ES UN MOVIMIENTO DE STOCK, y por eso no va al kardex: los insumos ya
 * salieron —correctamente— cuando el plato se preparó. Lo que se perdió acá es
 * el PLATO y su precio de venta, que es otra pregunta y otro número.
 *
 * Guarda el precio congelado, no una referencia: el día que suba la carta, lo
 * que se perdió el mes pasado tiene que seguir valiendo lo que valía.
 */
export class PlatosPerdidos1784800000000 implements MigrationInterface {
  name = 'PlatosPerdidos1784800000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "restaurant_platos_perdidos" (
        "id" uuid PRIMARY KEY,
        "tenant_id" varchar(100) NOT NULL,
        "sucursal_id" uuid NOT NULL,
        "comanda_id" uuid NOT NULL,
        "descripcion" varchar(200) NOT NULL,
        "cantidad" numeric(14,3) NOT NULL,
        "precio_unitario" integer NOT NULL,
        "motivo" varchar(200) NOT NULL,
        "usuario_id" uuid,
        "perdido_en" timestamptz NOT NULL DEFAULT now()
      )
    `);
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_restaurant_platos_perdidos_fecha"
         ON "restaurant_platos_perdidos" ("tenant_id", "sucursal_id", "perdido_en")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS "restaurant_platos_perdidos"`);
  }
}
