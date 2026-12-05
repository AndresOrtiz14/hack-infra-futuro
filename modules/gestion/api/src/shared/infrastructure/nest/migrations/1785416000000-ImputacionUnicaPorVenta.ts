import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Una venta se imputa a lo más UNA vez por cobro, y lo garantiza la base.
 *
 * La regla ya vivía en el dominio (RN-08, `ImputacionDuplicadaException`),
 * pero solo en memoria: la tabla aceptaba dos filas (cobro, venta) idénticas
 * sin chistar. Es la mitad P7 del arreglo de la sobre imputación — la otra
 * mitad es el recomputo del pendiente bajo advisory lock por venta
 * (`validarImputacionesBajoCandado`), que es quien frena a DOS COBROS
 * DISTINTOS imputando la misma venta a la vez. Este índice deja a la base
 * como testigo de la parte que sí puede vigilar sola.
 *
 * Sin `tenant_id` porque la tabla no lo tiene: la imputación es hija de
 * `tesoreria_cobros`, que ya es del negocio — (cobro, venta) es único global.
 *
 * Mismo criterio que `1784550000000-CajaAtomicaIndiceUnico`: si un entorno ya
 * tiene duplicados (el bug del dominio o un dato migrado), el CREATE UNIQUE
 * abortaría el arranque con un error críptico; mejor fallar con instrucciones
 * y NO borrar nada automáticamente — son imputaciones de plata que alguien
 * registró.
 */
export class ImputacionUnicaPorVenta1785416000000 implements MigrationInterface {
  name = 'ImputacionUnicaPorVenta1785416000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    const duplicados = await queryRunner.query(`
      SELECT cobro_id, venta_id, count(*) AS filas
      FROM "tesoreria_imputaciones_cobro"
      GROUP BY 1, 2 HAVING count(*) > 1`);
    if (duplicados.length > 0) {
      throw new Error(
        `No se puede crear UQ_tesoreria_imputaciones_cobro_cobro_venta: hay ${duplicados.length} ` +
          `pares (cobro, venta) duplicados. Hay que conciliar a mano antes de migrar: conservar la ` +
          `primera fila, mover las demás a una tabla de cuarentena y verificar el saldo pendiente de ` +
          `cada venta afectada. Duplicados: ${JSON.stringify(duplicados)}`,
      );
    }
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_tesoreria_imputaciones_cobro_cobro_venta" ` +
        `ON "tesoreria_imputaciones_cobro" ("cobro_id", "venta_id")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX IF EXISTS "UQ_tesoreria_imputaciones_cobro_cobro_venta"`);
  }
}
