import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * LA FOTO DEL VOUCHER DE TRANSBANK, CIFRADA (C3 del cierre de caja).
 *
 * Con una máquina suelta el voucher de cierre es la ÚNICA evidencia de lo que
 * pasó por tarjeta en el turno. El total y las operaciones van en la línea de
 * tarjeta del cierre (jsonb `lineas`, C2); la foto va acá, aparte, porque es
 * un binario de hasta 500 KB que no tiene por qué viajar con cada lectura del
 * historial.
 *
 * Cifrada en reposo con el mismo cofre de la bóveda de firma (`bytea`, nunca
 * data URI en texto claro), una por cierre (la clave es el cierre), y se va
 * con el cierre si algún día se borra (ON DELETE CASCADE).
 */
export class VoucherDelCierre1785220000000 implements MigrationInterface {
  name = 'VoucherDelCierre1785220000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE IF NOT EXISTS "tesoreria_vouchers" (
         "cierre_id" uuid PRIMARY KEY REFERENCES "tesoreria_cierres_caja"("id") ON DELETE CASCADE,
         "tenant_id" varchar(100) NOT NULL,
         "foto_cifrada" bytea NOT NULL,
         "bytes" integer NOT NULL,
         "usuario_id" uuid,
         "subido_en" timestamptz NOT NULL DEFAULT now()
       )`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "idx_tesoreria_vouchers_tenant" ON "tesoreria_vouchers" ("tenant_id")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS "tesoreria_vouchers"`);
  }
}
