import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * EL PEDIDO QUE "NO ESTABA" SE PUEDE REPARTIR OTRO DÍA (revisión del 28-11-2026).
 *
 * El índice único de las paradas era solo sobre el pedido, aunque su
 * comentario decía "del mismo día": un pedido podía estar en UNA parada en toda
 * su vida. El que no se entregó hoy no se podía subir a la ruta de mañana, y
 * armarla daba error interno.
 *
 * Ahora la regla es la que importa: un pedido va en una sola parada que esté
 * por entregar o entregada. La parada que terminó en "no estaba" o "rechazó" ya
 * no lo ata, y el pedido puede volver a salir. Dos camiones a la misma puerta,
 * o entregar dos veces lo mismo, siguen sin poder pasar, sea el día que sea.
 *
 * NO CHOCA CON LO QUE HAY: el índice de antes era más estricto (un pedido, una
 * fila), así que cualquier conjunto de filas que lo cumplía cumple este. Se
 * crea el nuevo antes de botar el viejo para no quedar sin regla en el medio.
 *
 * VOLVER ATRÁS puede no poderse: si un pedido ya se repartió en dos rutas (lo
 * que esta migración permite), el índice de antes no cabe. En ese caso `down`
 * se detiene y dice cuántos pedidos son, sin borrar nada: cada parada lleva lo
 * que se cobró en la puerta, y cuál sobra lo decide una persona.
 */
export class ElPedidoQueNoEstabaSeReparteOtroDia1788135000000 implements MigrationInterface {
  name = 'ElPedidoQueNoEstabaSeReparteOtroDia1788135000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE UNIQUE INDEX IF NOT EXISTS "UQ_despacho_paradas_pedido_en_curso"
         ON "despacho_rutas_paradas" ("pedido_id")
         WHERE "estado" IN ('por_entregar', 'entregada')`,
    );
    await queryRunner.query(`DROP INDEX IF EXISTS "UQ_despacho_paradas_pedido"`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    const repetidos = (await queryRunner.query(
      `SELECT count(*)::int AS pedidos
         FROM (SELECT "pedido_id" FROM "despacho_rutas_paradas" GROUP BY "pedido_id" HAVING count(*) > 1) r`,
    )) as Array<{ pedidos: number }>;
    const pedidos = repetidos[0]?.pedidos ?? 0;
    if (pedidos > 0) {
      throw new Error(
        `No se puede volver al índice de antes: ${pedidos} pedido(s) ya se repartieron en más de una ruta. ` +
          'Hay que decidir a mano qué parada queda de cada uno; esta migración no borra ninguna.',
      );
    }
    await queryRunner.query(
      `CREATE UNIQUE INDEX IF NOT EXISTS "UQ_despacho_paradas_pedido"
         ON "despacho_rutas_paradas" ("pedido_id")`,
    );
    await queryRunner.query(`DROP INDEX IF EXISTS "UQ_despacho_paradas_pedido_en_curso"`);
  }
}
