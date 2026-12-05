import { MigrationInterface, QueryRunner } from "typeorm";

/**
 * El buzón se rinde (P6): estado de fracaso definitivo para el outbox.
 *
 * El incidente que lo motiva es el del 23-08 en donclaudiominimarket: quince
 * cobros en efectivo cuyo handler lanzaba porque la cuenta destino estaba
 * apagada. Sin tope de intentos ni estado de fracaso, esas filas iban a seguir
 * reintentando una vez por hora hasta el fin de los tiempos, y el único rastro
 * era la columna `last_error` de una tabla que nadie abre: $53.391 figurando
 * como pagados sin haber entrado a ninguna caja, y nadie enterado.
 *
 * `fracasado_en` nullable y SIN default: `null` = la fila sigue en juego, que
 * es como nacen todas y como quedan las existentes al migrar (ninguna fila de
 * producción se da por perdida por migrar: el poller decide fila por fila con
 * el tope nuevo).
 *
 * El índice de fracasados es PARCIAL por la misma razón que
 * `idx_outbox_pendientes` (ver 1784530000000-OutboxBackoff): la tabla crece
 * para siempre con filas publicadas y los fracasos se cuentan con los dedos;
 * indexar el resto sería pagar por lo que nunca se consulta. Sirve al listado
 * de la bandeja (`GET /outbox/fracasados`, ordenado por fecha de fracaso).
 *
 * `idx_outbox_pendientes` queda intacto a propósito: sigue siendo el índice
 * del lote y las filas fracasadas que quedan adentro son tan pocas que no
 * pesan. Reescribirlo acá arriesgaría al resto de los procesos que ya lo usan
 * por nada.
 */
export class ElBuzonSeRinde1785340000000 implements MigrationInterface {
    name = 'ElBuzonSeRinde1785340000000'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "outbox_events" ADD "fracasado_en" TIMESTAMP WITH TIME ZONE`);
        await queryRunner.query(
            `CREATE INDEX "idx_outbox_fracasados" ON "outbox_events" ("fracasado_en") WHERE "fracasado_en" IS NOT NULL`,
        );
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`DROP INDEX "idx_outbox_fracasados"`);
        await queryRunner.query(`ALTER TABLE "outbox_events" DROP COLUMN "fracasado_en"`);
    }
}
