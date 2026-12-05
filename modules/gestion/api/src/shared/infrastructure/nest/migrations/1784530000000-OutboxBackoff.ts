import { MigrationInterface, QueryRunner } from "typeorm";

/**
 * Backoff exponencial para el poller del outbox.
 *
 * El problema que resuelve NO es hipotético: el poller lee las filas pendientes
 * más viejas primero, con un límite por corrida (50). Un evento que falla
 * siempre nunca sale de la cola y se queda con su lugar en el lote para
 * siempre. En la base de desarrollo eso dejó 50 filas envenenadas (hasta 6699
 * intentos, uno cada 30 s durante días) tapando a 12 filas que el poller JAMÁS
 * llegó a leer — `attempts = 0` en todas. O sea que la garantía del outbox
 * ("se reintenta hasta que el handler tenga éxito") estaba rota justo para las
 * filas nuevas.
 *
 * `next_attempt_at` nullable y SIN default: `null` = elegible ya. Así toda fila
 * nueva entra al primer tick, y las que ya existían al migrar no quedan
 * apartadas por accidente.
 *
 * El índice es PARCIAL porque la tabla crece para siempre con filas publicadas
 * mientras el conjunto pendiente se queda en decenas: indexar las publicadas
 * sería pagar por lo que nunca se consulta.
 */
export class OutboxBackoff1784530000000 implements MigrationInterface {
    name = 'OutboxBackoff1784530000000'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "outbox_events" ADD "next_attempt_at" TIMESTAMP WITH TIME ZONE`);
        await queryRunner.query(
            `CREATE INDEX "idx_outbox_pendientes" ON "outbox_events" ("next_attempt_at" NULLS FIRST, "created_at") WHERE "published_at" IS NULL`,
        );
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`DROP INDEX "idx_outbox_pendientes"`);
        await queryRunner.query(`ALTER TABLE "outbox_events" DROP COLUMN "next_attempt_at"`);
    }
}
