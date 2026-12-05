import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Toda nota de crédito y de débito queda con su local, y para siempre.
 *
 * Hasta ahora la columna admitía vacío y el sistema la reescribía en cada
 * guardado con el local de la sesión: la nota hecha desde "Todos los locales"
 * quedaba sin local, y la que el SII aceptaba también (eso lo guarda un
 * proceso que no está parado en ningún local). Reportes sumaba esas notas en
 * todos los locales a la vez.
 *
 * El código ya no la reescribe. Esta migración rellena las que hayan quedado
 * vacías y recién después la pone obligatoria. El relleno va por orden de
 * confianza, cada paso solo sobre las que siguen vacías:
 *
 *  1. Nota de crédito: el local donde volvió la mercadería (los movimientos de
 *     stock `nota-credito:{id}:{línea}`). Es la huella más directa de dónde se
 *     hizo la devolución.
 *  2. El local de la caja de donde salió la plata (`nota-credito:{id}` o
 *     `nota-debito:{id}` en los movimientos de caja), si ese movimiento tiene
 *     local.
 *  3. El local de la venta que la nota corrige, que es lo que asumía Reportes.
 *
 * Toca solo filas con `sucursal_id IS NULL`. Al 18-10-2026 producción tiene 5
 * notas de crédito, todas con local, y ninguna de débito: no cambia nada.
 */
export class LasNotasSeQuedanEnSuLocal1785800000000 implements MigrationInterface {
  name = 'LasNotasSeQuedanEnSuLocal1785800000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // 1. Donde volvió la mercadería. Una nota con líneas en dos locales no
    // debería existir (se repone en un solo local); si existiera, se toma el
    // local de la primera línea en vez de inventar un reparto.
    await queryRunner.query(`
      UPDATE "notas_credito" n
         SET "sucursal_id" = m."sucursal_id"
        FROM (
          SELECT DISTINCT ON (split_part("referencia_id", ':', 2))
                 split_part("referencia_id", ':', 2) AS nota_id,
                 "tenant_id",
                 "sucursal_id"
            FROM "inventario_movimientos"
           WHERE "referencia_id" LIKE 'nota-credito:%'
             AND "sucursal_id" IS NOT NULL
           ORDER BY split_part("referencia_id", ':', 2), "referencia_id"
        ) m
       WHERE n."sucursal_id" IS NULL
         AND m."tenant_id" = n."tenant_id"
         AND m.nota_id = n."id"::text
    `);

    // 2. De qué caja salió la plata.
    for (const [tabla, prefijo] of [
      ['notas_credito', 'nota-credito'],
      ['notas_debito', 'nota-debito'],
    ]) {
      await queryRunner.query(`
        UPDATE "${tabla}" n
           SET "sucursal_id" = mc."sucursal_id"
          FROM "tesoreria_movimientos_caja" mc
         WHERE n."sucursal_id" IS NULL
           AND mc."tenant_id" = n."tenant_id"
           AND mc."referencia_id" = '${prefijo}:' || n."id"::text
           AND mc."sucursal_id" IS NOT NULL
      `);
    }

    // 3. El local de la venta que corrige. La venta siempre tiene local
    // (`comprobantes_venta.sucursal_id` es obligatoria desde VentasPorSucursal).
    for (const tabla of ['notas_credito', 'notas_debito']) {
      await queryRunner.query(`
        UPDATE "${tabla}" n
           SET "sucursal_id" = c."sucursal_id"
          FROM "comprobantes_venta" c
         WHERE n."sucursal_id" IS NULL
           AND c."id" = n."comprobante_id"
           AND c."tenant_id" = n."tenant_id"
      `);
    }

    // Después de los tres pasos no puede quedar ninguna sin local: toda nota
    // corrige una venta, y toda venta tiene local. Si queda alguna, algo se
    // rompió de una forma que no se previó; seguir dejaría una devolución que
    // no es de ningún local.
    for (const tabla of ['notas_credito', 'notas_debito']) {
      const huerfanas = (await queryRunner.query(
        `SELECT count(*)::int AS n FROM "${tabla}" WHERE "sucursal_id" IS NULL`,
      )) as Array<{ n: number }>;
      if (huerfanas[0].n > 0) {
        throw new Error(
          `Hay ${huerfanas[0].n} filas en ${tabla} sin local después del relleno. ` +
            'Revisar a mano antes de seguir.',
        );
      }
    }

    for (const tabla of ['notas_credito', 'notas_debito']) {
      await queryRunner.query(`ALTER TABLE "${tabla}" ALTER COLUMN "sucursal_id" SET NOT NULL`);
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // Se vuelve a admitir vacío; el relleno no se deshace, porque el local que
    // se le puso a cada nota es el correcto y borrarlo no devuelve nada.
    for (const tabla of ['notas_credito', 'notas_debito']) {
      await queryRunner.query(`ALTER TABLE "${tabla}" ALTER COLUMN "sucursal_id" DROP NOT NULL`);
    }
  }
}
