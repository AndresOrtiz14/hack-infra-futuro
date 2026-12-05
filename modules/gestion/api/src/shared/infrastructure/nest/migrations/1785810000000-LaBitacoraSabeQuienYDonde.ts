import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * LA BITÁCORA SABE QUIÉN, DÓNDE Y QUÉ (identidad), desde el 18-10-2026.
 *
 * `identidad_auditoria` existía pero nadie la escribía, y aunque lo hiciera no
 * decía en qué local pasó, ni qué fue exactamente, ni tenía cómo no anotar dos
 * veces el mismo hecho. Esto agrega:
 *
 * - `que`: la clave fina ('venta.anulada', 'caja.retiro'), por la que filtra la
 *   pantalla "Bitácora".
 * - `sucursal_id`: el local donde pasó.
 * - `datos`: el antes y el después, o los números que importan.
 * - `origen`: 'evento' o 'accion', por dónde llegó la fila.
 * - `clave_unica` con índice único `(tenant_id, clave_unica)`: cada handler de
 *   eventos corre dos veces (camino rápido y buzón) y el segundo tiene que
 *   chocar acá y no escribir. Los NULL no chocan entre sí, así que las filas
 *   sin clave (las acciones HTTP) no se ven afectadas.
 * - El índice `(tenant_id, entidad, objeto_id, occurred_on)` para "Ver quién lo
 *   tocó" de una ficha, que hoy recorre el negocio entero.
 *
 * NO se agrega un `(tenant_id, occurred_on DESC)`: ya existe
 * `idx_identidad_auditoria_tenant_fecha` sobre `(tenant_id, occurred_on)`, y
 * Postgres recorre un btree hacia atrás igual de bien. Uno igual al revés solo
 * duplicaría el costo de cada INSERT.
 *
 * Solo agrega columnas que admiten vacío e índices. La tabla está vacía en
 * producción (0 filas al 18-10), así que no hay nada que rellenar ni manera de
 * que el índice único choque al crearse.
 */
export class LaBitacoraSabeQuienYDonde1785810000000 implements MigrationInterface {
  name = 'LaBitacoraSabeQuienYDonde1785810000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "identidad_auditoria" ADD COLUMN "que" character varying(80)`);
    await queryRunner.query(`ALTER TABLE "identidad_auditoria" ADD COLUMN "sucursal_id" uuid`);
    await queryRunner.query(`ALTER TABLE "identidad_auditoria" ADD COLUMN "datos" jsonb`);
    await queryRunner.query(`ALTER TABLE "identidad_auditoria" ADD COLUMN "origen" character varying(10)`);
    await queryRunner.query(`ALTER TABLE "identidad_auditoria" ADD COLUMN "clave_unica" character varying(300)`);
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_identidad_auditoria_tenant_clave" ON "identidad_auditoria" ("tenant_id", "clave_unica")`,
    );
    await queryRunner.query(
      `CREATE INDEX "idx_identidad_auditoria_objeto" ON "identidad_auditoria" ("tenant_id", "entidad", "objeto_id", "occurred_on")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX IF EXISTS "idx_identidad_auditoria_objeto"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "UQ_identidad_auditoria_tenant_clave"`);
    await queryRunner.query(`ALTER TABLE "identidad_auditoria" DROP COLUMN "clave_unica"`);
    await queryRunner.query(`ALTER TABLE "identidad_auditoria" DROP COLUMN "origen"`);
    await queryRunner.query(`ALTER TABLE "identidad_auditoria" DROP COLUMN "datos"`);
    await queryRunner.query(`ALTER TABLE "identidad_auditoria" DROP COLUMN "sucursal_id"`);
    await queryRunner.query(`ALTER TABLE "identidad_auditoria" DROP COLUMN "que"`);
  }
}
