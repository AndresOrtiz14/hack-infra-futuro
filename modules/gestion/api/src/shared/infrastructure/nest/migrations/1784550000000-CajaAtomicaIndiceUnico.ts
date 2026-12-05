import { MigrationInterface, QueryRunner } from "typeorm";

/**
 * Cierra el hilo que dejó abierto `1784540000000-IdempotenciaConIndicesUnicos`:
 * ahí `tesoreria_movimientos_caja` quedó afuera a propósito, porque el saldo y
 * su testigo se commiteaban por separado y un índice único habría rechazado la
 * segunda fila del kardex **con el saldo ya duplicado** — peor que el problema.
 *
 * Ya no: `TypeOrmCuentaRepository.aplicarMovimientoAtomico` escribe los dos
 * dentro de una transacción, con lock sobre la fila de la caja.
 *
 * VA EN EL MISMO DEPLOY QUE EL CÓDIGO, en los dos sentidos:
 *  - si el índice entra con el código viejo corriendo, se crea justo el estado
 *    que la migración anterior advierte que no hay que crear;
 *  - si el código entra sin el índice, el `ON CONFLICT` del claim falla con
 *    "there is no unique or exclusion constraint matching the ON CONFLICT
 *    specification" y NINGÚN movimiento de caja se puede aplicar.
 *
 * Parcial porque `POST /cuentas/:id/movimientos` no manda referencia y todo
 * movimiento manual queda en NULL. En Postgres varios NULL no colisionan en un
 * UNIQUE, pero el índice parcial lo deja explícito y además no los indexa.
 *
 * Sin `CONCURRENTLY` porque las migraciones de TypeORM corren dentro de una
 * transacción. Con un kardex chico es irrelevante; el día que haya uno grande
 * de verdad, este DDL va fuera de migración.
 */
export class CajaAtomicaIndiceUnico1784550000000 implements MigrationInterface {
    name = 'CajaAtomicaIndiceUnico1784550000000'

    public async up(queryRunner: QueryRunner): Promise<void> {
        // `tesoreria_movimientos_caja` es la única tabla donde la carrera que
        // venimos a cerrar YA PUDO producir duplicados. En un entorno donde
        // disparó, el CREATE UNIQUE aborta y bloquea el arranque de la app con
        // un error críptico. Mejor fallar con algo accionable. No se borra
        // nada automáticamente: son movimientos de plata que alguien hizo.
        const duplicados = await queryRunner.query(`
            SELECT tenant_id, referencia_id, count(*) AS filas
            FROM "tesoreria_movimientos_caja"
            WHERE referencia_id IS NOT NULL
            GROUP BY 1, 2 HAVING count(*) > 1`);
        if (duplicados.length > 0) {
            throw new Error(
                `No se puede crear UQ_tesoreria_movimientos_caja_tenant_referencia: hay ${duplicados.length} ` +
                `referencias duplicadas (plata aplicada dos veces). Hay que conciliar a mano antes de migrar: ` +
                `conservar la primera fila por fecha, mover las demás a una tabla de cuarentena y corregir el ` +
                `saldo_actual de la caja afectada. Duplicados: ${JSON.stringify(duplicados)}`,
            );
        }
        await queryRunner.query(`DROP INDEX IF EXISTS "IDX_tesoreria_movimientos_caja_tenant_referencia"`);
        await queryRunner.query(
            `CREATE UNIQUE INDEX "UQ_tesoreria_movimientos_caja_tenant_referencia" ` +
            `ON "tesoreria_movimientos_caja" ("tenant_id", "referencia_id") WHERE "referencia_id" IS NOT NULL`,
        );
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`DROP INDEX "UQ_tesoreria_movimientos_caja_tenant_referencia"`);
        await queryRunner.query(
            `CREATE INDEX "IDX_tesoreria_movimientos_caja_tenant_referencia" ` +
            `ON "tesoreria_movimientos_caja" ("tenant_id", "referencia_id")`,
        );
    }
}
