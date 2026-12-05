import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * La clave con la que el que llama identifica UN intento de cobro.
 *
 * EL PROBLEMA: el cajero cobra $30.000, el wifi se corta al confirmar, la
 * pantalla queda pensando, toca de nuevo. `POST /cobros` registraba un cobro
 * NUEVO por llamada: la cuenta corriente recibía dos abonos (referencias
 * distintas, la idempotencia no los veía) y la caja se acreditaba dos veces —
 * al cerrar el turno, el sistema esperaba $30.000 más de los que había en el
 * cajón y el cajero quedaba con un faltante que no cometió.
 *
 * Mismo patrón que `UQ_comprobantes_venta_tenant_clave` (migración
 * 1784570000000): la clave la genera la pantalla una vez por intento, y el
 * índice único parcial hace que dos llamadas con la misma clave —incluso en
 * paralelo— dejen UN cobro; el caso de uso devuelve el que ya estaba. Parcial
 * porque la columna es nullable: el salón manda su propio `id` derivado y los
 * clientes viejos no mandan clave, y esos NULL no deben competir entre sí.
 *
 * No hace falta chequear duplicados preexistentes: la columna nace acá, así
 * que no hay filas que puedan chocar.
 */
export class CobroClaveIdempotencia1785415000000 implements MigrationInterface {
  name = 'CobroClaveIdempotencia1785415000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "tesoreria_cobros" ADD COLUMN IF NOT EXISTS "clave_idempotencia" character varying(100)`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX IF NOT EXISTS "UQ_tesoreria_cobros_tenant_clave" ` +
        `ON "tesoreria_cobros" ("tenant_id", "clave_idempotencia") WHERE "clave_idempotencia" IS NOT NULL`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX IF EXISTS "UQ_tesoreria_cobros_tenant_clave"`);
    await queryRunner.query(
      `ALTER TABLE "tesoreria_cobros" DROP COLUMN IF EXISTS "clave_idempotencia"`,
    );
  }
}
