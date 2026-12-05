import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Las reservas del tope de fiado: el cupo se CONSUME, no se pregunta.
 *
 * EL PROBLEMA: el tope de fiado se verificaba leyendo la deuda sin candado y
 * sin dejar rastro. Dos ventas fiadas simultáneas (el cliente en la caja 1,
 * la señora con la misma cuenta en la caja 2) leían la misma deuda y las dos
 * pasaban: con tope de $50.000 y deuda de $45.000, dos ventas de $4.000
 * entraban juntas y el cliente terminaba debiendo $53.000.
 *
 * Cada verificación aprobada deja una RESERVA en esta tabla, escrita bajo el
 * candado de la fila de la cuenta corriente: la segunda venta en paralelo ve
 * la reserva de la primera y rebota. Cuando el cargo real de la venta
 * aterriza en el kardex (misma sección crítica), consume la reserva para no
 * contar la misma plata dos veces. `expira_en` es la red de seguridad: una
 * venta que reservó y nunca llegó a emitirse (folio caído, validación
 * posterior) libera el cupo sola al vencer, sin limpieza manual.
 *
 * Aditiva pura: tabla nueva, nada que migrar ni verificar.
 */
export class ReservasDeFiado1785418000000 implements MigrationInterface {
  name = 'ReservasDeFiado1785418000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE "tesoreria_reservas_fiado" (
         "id" uuid NOT NULL,
         "tenant_id" character varying(100) NOT NULL,
         "cuenta_corriente_id" uuid NOT NULL,
         "monto" integer NOT NULL,
         "creada_en" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
         "expira_en" TIMESTAMP WITH TIME ZONE NOT NULL,
         CONSTRAINT "PK_tesoreria_reservas_fiado" PRIMARY KEY ("id")
       )`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_tesoreria_reservas_fiado_cuenta" ` +
        `ON "tesoreria_reservas_fiado" ("tenant_id", "cuenta_corriente_id")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_tesoreria_reservas_fiado_cuenta"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "tesoreria_reservas_fiado"`);
  }
}
