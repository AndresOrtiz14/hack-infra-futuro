import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Una mesa que pidió la cuenta SIGUE OCUPADA.
 *
 * El candado que impide dos comandas a la vez sobre una mesa solo miraba el
 * estado `abierta`. Como "pedir la cuenta" deja la comanda en `cerrada`, para
 * el candado la mesa quedaba libre: se le podía abrir una comanda nueva encima
 * de comida sin pagar y la cuenta vieja quedaba inalcanzable.
 *
 * Ahora cubre los dos estados en que la mesa todavía tiene plata pendiente.
 * `facturada` y `anulada` sí liberan la mesa, que es lo correcto: ahí ya no
 * queda nada por cobrar.
 *
 * SI YA HAY MESAS CON DOS CUENTAS VIVAS, esta migración se niega a correr en
 * vez de arreglarlo sola. Cuál de esas cuentas se cobra y cuál se anula es
 * plata de un cliente real que comió: lo decide el restaurant, no una
 * migración. El mensaje dice exactamente qué mesas revisar.
 */
export class MesaOcupadaTambienAlCerrar1784860000000 implements MigrationInterface {
  name = 'MesaOcupadaTambienAlCerrar1784860000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    const conflictos: Array<{ mesa_id: string; cuentas: string }> = await queryRunner.query(
      `SELECT "mesa_id", count(*)::text AS cuentas
         FROM "restaurant_comandas"
        WHERE "estado" IN ('abierta', 'cerrada')
        GROUP BY "mesa_id"
       HAVING count(*) > 1`,
    );
    if (conflictos.length > 0) {
      const detalle = conflictos
        .map((c) => `${c.mesa_id} (${c.cuentas} cuentas)`)
        .join(', ');
      throw new Error(
        'Hay mesas con más de una cuenta viva, que es justamente lo que este candado ' +
          'viene a impedir. Antes de correr esta migración hay que cobrar o anular las ' +
          'cuentas sobrantes desde el salón, porque cuál se cobra es plata de un cliente ' +
          `y no lo puede decidir el sistema. Mesas a revisar: ${detalle}`,
      );
    }

    await queryRunner.query(`DROP INDEX IF EXISTS "UQ_restaurant_comanda_abierta"`);
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_restaurant_comanda_abierta"
         ON "restaurant_comandas" ("mesa_id")
       WHERE "estado" IN ('abierta', 'cerrada')`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX IF EXISTS "UQ_restaurant_comanda_abierta"`);
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_restaurant_comanda_abierta"
         ON "restaurant_comandas" ("mesa_id") WHERE "estado" = 'abierta'`,
    );
  }
}
