import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * LOS COBROS PAGADOS QUE NUNCA DEJARON SU ABONO EN LA CUENTA DEL CLIENTE
 * (#168 de la lista del 29-11-2026). Arreglo de datos de una sola vez.
 *
 * EL CASO: del 23 al 26 de agosto de 2026 la cajera del minimarket cobró en
 * efectivo 18 ventas por $57.791 y el sistema guardó cada cobro como pagado,
 * pero el evento que aplica el cobro (`cobro.registrado`, ver
 * `AplicarCobroAtomicoStore.aplicar`) no llegó a escribir ni el abono en la
 * cuenta de Consumidor final ni el movimiento de caja. Por eso Consumidor final
 * dice que debe esa plata, que ya entró al cajón en su día. Desde el 26-08 no
 * volvió a pasar.
 *
 * QUÉ HACE: a cada cobro PAGADO, con imputaciones a ventas que dejaron su cargo
 * en la cuenta corriente de su cliente, y SIN ningún movimiento con su id en
 * esa cuenta, le escribe el abono que faltó, igual al que escribe el código
 * cuando el cobro sale bien:
 *  - tipo `abono`, origen `cobro`, referencia = id del cobro;
 *  - monto = el total del cobro (la suma de sus imputaciones);
 *  - fecha = la del pago (`fecha_pago`, o `fecha` si falta), que es cuando el
 *    código lo habría escrito;
 *  - local = el que anotó el evento del cobro en el buzón (o, si ya no está,
 *    el del cargo de la venta).
 * Y baja `saldo_deudor` de esa cuenta en lo mismo: el saldo se guarda en
 * `tesoreria_cuentas_corrientes.saldo_deudor` y el código lo mueve junto con
 * cada movimiento (`CuentaCorrienteCliente.aplicar`), no se recalcula.
 *
 * QUÉ NO HACE: no toca la caja (`tesoreria_movimientos_caja`) ni los cierres.
 * Esa plata entró al cajón en su día y ya se contó en esos cierres.
 *
 * QUEDAN FUERA, para no pisar al código:
 *  - el cobro cuyo `cobro.registrado` sigue esperando en el buzón (ni publicado
 *    ni fracasado): lo va a aplicar el buzón, con caja y abono juntos;
 *  - el cobro de menos de un día: puede estar aplicándose en este momento.
 *
 * En producción deberían salir 18 cobros por $57.791, todos del 23 al 26 de
 * agosto de 2026, en el negocio real (la consulta de solo lectura para
 * comprobarlo va en el cuerpo del PR).
 *
 * REVERSIBLE: guarda en `respaldo_abonos_de_cobro_repuestos` cada abono que
 * agregó. El `down` borra esos movimientos, devuelve el saldo de cada cuenta en
 * lo que se borró y elimina la tabla.
 *
 * CUIDADO DESPUÉS: el `cobro.registrado` fracasado de esos cobros no se
 * reencola. Con el abono ya escrito, el reintento choca contra el índice único
 * de la cuenta (`UQ_tesoreria_mov_cta_cte_cuenta_referencia`) y no aplica nada
 * (no duplica, pero vuelve a fracasar).
 */
export class LosCobrosSinAbonoDejanSuAbono1788141680000 implements MigrationInterface {
  name = 'LosCobrosSinAbonoDejanSuAbono1788141680000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "respaldo_abonos_de_cobro_repuestos" (
        "movimiento_id" uuid NOT NULL,
        "tenant_id" uuid NOT NULL,
        "cuenta_corriente_id" uuid NOT NULL,
        "cobro_id" uuid NOT NULL,
        "monto" integer NOT NULL,
        "fecha" timestamptz NOT NULL,
        "sucursal_id" uuid,
        "repuesto_en" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "PK_respaldo_abonos_de_cobro_repuestos" PRIMARY KEY ("movimiento_id")
      )`);

    // 1. Lo que se va a agregar, con el id del movimiento ya elegido.
    await queryRunner.query(`
      INSERT INTO "respaldo_abonos_de_cobro_repuestos"
        ("movimiento_id", "tenant_id", "cuenta_corriente_id", "cobro_id", "monto", "fecha", "sucursal_id")
      ${COBROS_SIN_ABONO}
      SELECT gen_random_uuid(), tenant_id, cuenta_corriente_id, cobro_id, monto, fecha, sucursal_id
        FROM sin_abono
       WHERE monto > 0`);

    // 2. Los abonos, iguales a los que escribe el cobro que sale bien.
    await queryRunner.query(`
      INSERT INTO "tesoreria_movimientos_cta_cte"
        ("id", "tenant_id", "cuenta_corriente_id", "tipo", "monto", "origen", "referencia_id", "fecha", "sucursal_id")
      SELECT r.movimiento_id, r.tenant_id, r.cuenta_corriente_id, 'abono', r.monto, 'cobro', r.cobro_id::text, r.fecha, r.sucursal_id
        FROM "respaldo_abonos_de_cobro_repuestos" r`);

    // 3. El saldo de cada cuenta baja en lo que se le abonó.
    await queryRunner.query(`
      UPDATE "tesoreria_cuentas_corrientes" cc
         SET "saldo_deudor" = cc."saldo_deudor" - r.total
        FROM (SELECT "cuenta_corriente_id", SUM("monto") AS total
                FROM "respaldo_abonos_de_cobro_repuestos"
               GROUP BY "cuenta_corriente_id") r
       WHERE cc."id" = r."cuenta_corriente_id"`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // Solo lo que esta migración agregó, y el saldo vuelve en lo que de verdad se borró.
    await queryRunner.query(`
      WITH borrados AS (
        DELETE FROM "tesoreria_movimientos_cta_cte" m
         USING "respaldo_abonos_de_cobro_repuestos" r
         WHERE m."id" = r."movimiento_id"
        RETURNING m."cuenta_corriente_id", m."monto"
      )
      UPDATE "tesoreria_cuentas_corrientes" cc
         SET "saldo_deudor" = cc."saldo_deudor" + b.total
        FROM (SELECT "cuenta_corriente_id", SUM("monto") AS total FROM borrados GROUP BY "cuenta_corriente_id") b
       WHERE cc."id" = b."cuenta_corriente_id"`);
    await queryRunner.query(`DROP TABLE "respaldo_abonos_de_cobro_repuestos"`);
  }
}

/**
 * Los cobros pagados con imputaciones a ventas que tienen su cargo en la
 * cuenta del cliente del cobro, y ningún movimiento con el id del cobro en esa
 * cuenta. Es un `WITH`: lo usa el `up` y, copiada como `SELECT`, la consulta de
 * solo lectura del PR.
 */
const COBROS_SIN_ABONO = `
  WITH sin_abono AS (
    SELECT c.id AS cobro_id,
           c.tenant_id,
           cc.id AS cuenta_corriente_id,
           COALESCE(c.fecha_pago, c.fecha) AS fecha,
           (SELECT SUM(i.monto) FROM tesoreria_imputaciones_cobro i WHERE i.cobro_id = c.id)::integer AS monto,
           COALESCE(
             (SELECT o.sucursal_id FROM outbox_events o
               WHERE o.tenant_id = c.tenant_id AND o.aggregate_id = c.id AND o.event_name = 'cobro.registrado'
               ORDER BY o.created_at LIMIT 1),
             (SELECT m.sucursal_id FROM tesoreria_imputaciones_cobro i
                JOIN tesoreria_movimientos_cta_cte m
                  ON m.tenant_id = c.tenant_id AND m.cuenta_corriente_id = cc.id
                 AND m.origen = 'venta' AND m.tipo = 'cargo' AND m.referencia_id = i.venta_id::text
               WHERE i.cobro_id = c.id AND m.sucursal_id IS NOT NULL
               ORDER BY m.fecha LIMIT 1)
           ) AS sucursal_id
      FROM tesoreria_cobros c
      JOIN tesoreria_cuentas_corrientes cc ON cc.tenant_id = c.tenant_id AND cc.cliente_id = c.cliente_id
     WHERE c.estado = 'pagado'
       AND COALESCE(c.fecha_pago, c.fecha) < now() - interval '1 day'
       AND EXISTS (
         SELECT 1 FROM tesoreria_imputaciones_cobro i
           JOIN tesoreria_movimientos_cta_cte m
             ON m.tenant_id = c.tenant_id AND m.cuenta_corriente_id = cc.id
            AND m.origen = 'venta' AND m.tipo = 'cargo' AND m.referencia_id = i.venta_id::text
          WHERE i.cobro_id = c.id)
       AND NOT EXISTS (
         SELECT 1 FROM tesoreria_movimientos_cta_cte m
          WHERE m.tenant_id = c.tenant_id AND m.cuenta_corriente_id = cc.id AND m.referencia_id = c.id::text)
       AND NOT EXISTS (
         SELECT 1 FROM outbox_events o
          WHERE o.tenant_id = c.tenant_id AND o.aggregate_id = c.id AND o.event_name = 'cobro.registrado'
            AND o.published_at IS NULL AND o.fracasado_en IS NULL)
  )`;
