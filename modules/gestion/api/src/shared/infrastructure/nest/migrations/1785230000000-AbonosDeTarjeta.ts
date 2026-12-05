import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * EL ABONO DE TRANSBANK COMO REGISTRO PROPIO (C4 del cierre de caja).
 *
 * La plata de la tarjeta llega al banco uno o dos días hábiles después,
 * unificada y neta de comisión. Registrarla es una transferencia de "Transbank
 * por cobrar" al Banco (kardex de tesorería) más la comisión como gasto (libro
 * de compras). Esta tabla guarda EL ABONO como hecho: qué dijo el banco, qué
 * se concilió, cuánta comisión salió, y con qué clave llegó, para que el
 * reporte de conciliación lo liste sin reconstruirlo desde el kardex y para
 * que reintentar el mismo abono (misma clave) no duplique nada.
 *
 * `estado`: 'registrado' cuando la transferencia y el gasto quedaron; 'revertido'
 * cuando el gasto falló después de la transferencia y se deshizo (queda como
 * huella: el kardex tiene la ida y la vuelta).
 */
export class AbonosDeTarjeta1785230000000 implements MigrationInterface {
  name = 'AbonosDeTarjeta1785230000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE IF NOT EXISTS "tesoreria_abonos_tarjeta" (
         "id" uuid PRIMARY KEY,
         "tenant_id" varchar(100) NOT NULL,
         "clave" varchar(120) NOT NULL,
         "fecha" date NOT NULL,
         "monto_abonado" integer NOT NULL,
         "monto_conciliado" integer,
         "comision" integer,
         "desde" date,
         "hasta" date,
         "origen_id" uuid NOT NULL,
         "destino_id" uuid NOT NULL,
         "gasto_id" uuid,
         "estado" varchar(15) NOT NULL DEFAULT 'registrado',
         "usuario_id" uuid,
         "creado_en" timestamptz NOT NULL DEFAULT now(),
         CONSTRAINT "uq_tesoreria_abonos_tarjeta_clave" UNIQUE ("tenant_id", "clave")
       )`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "idx_tesoreria_abonos_tarjeta_fecha" ON "tesoreria_abonos_tarjeta" ("tenant_id", "fecha")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS "tesoreria_abonos_tarjeta"`);
  }
}
