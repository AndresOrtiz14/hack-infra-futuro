import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Una referencia genera a lo más UN movimiento por cuenta corriente, y lo
 * garantiza la base.
 *
 * EL PROBLEMA: la idempotencia del kardex de la cta cte era un "consulto si
 * ya existe y después escribo" respaldado por un índice COMÚN, no único
 * (`IDX_tesoreria_movimientos_cta_cte_referencia_id`), y encima preguntaba
 * por negocio y no por cuenta: dos cajeros registrando abonos a DOS clientes
 * distintos con la misma referencia en el recibo ("transferencia del 24")
 * dejaban al segundo cliente sin su abono, en silencio. El chequeo del
 * repositorio ya quedó acotado a la cuenta; este índice deja a la base como
 * testigo, que es la única que no depende de la disciplina de cada caso de
 * uso (P7).
 *
 * Va sobre (tenant, cuenta_corriente, referencia). No es parcial porque
 * `referencia_id` es NOT NULL en esta tabla: no hay NULL que excluir. El
 * índice común por referencia se queda: `buscarPorReferenciaMovimiento`
 * resuelve la cuenta dueña buscando por (tenant, referencia) y este índice
 * compuesto no sirve para esa consulta.
 *
 * SI YA HAY DUPLICADOS, LA MIGRACIÓN ABORTA CON INSTRUCCIONES Y NO BORRA
 * NADA: son movimientos de deuda de clientes reales (mismo criterio que
 * `1784550000000-CajaAtomicaIndiceUnico`). Conciliar a mano significa mirar
 * cada par, decidir cuál fila sobra, moverla a una tabla de cuarentena y
 * corregir el `saldo_deudor` de esa cuenta en el mismo acto.
 */
export class CtaCteReferenciaUnicaPorCuenta1785417000000 implements MigrationInterface {
  name = 'CtaCteReferenciaUnicaPorCuenta1785417000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    const duplicados = await queryRunner.query(`
      SELECT tenant_id, cuenta_corriente_id, referencia_id, count(*) AS filas
      FROM "tesoreria_movimientos_cta_cte"
      GROUP BY 1, 2, 3 HAVING count(*) > 1`);
    if (duplicados.length > 0) {
      throw new Error(
        `No se puede crear UQ_tesoreria_mov_cta_cte_cuenta_referencia: hay ${duplicados.length} ` +
          `referencias duplicadas dentro de una misma cuenta corriente (deuda aplicada dos veces). ` +
          `Hay que conciliar a mano antes de migrar: conservar la primera fila por fecha, mover las ` +
          `demás a una tabla de cuarentena y corregir el saldo_deudor de cada cuenta afectada. ` +
          `NO borrar nada automáticamente. Duplicados: ${JSON.stringify(duplicados)}`,
      );
    }
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_tesoreria_mov_cta_cte_cuenta_referencia" ` +
        `ON "tesoreria_movimientos_cta_cte" ("tenant_id", "cuenta_corriente_id", "referencia_id")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX IF EXISTS "UQ_tesoreria_mov_cta_cte_cuenta_referencia"`);
  }
}
