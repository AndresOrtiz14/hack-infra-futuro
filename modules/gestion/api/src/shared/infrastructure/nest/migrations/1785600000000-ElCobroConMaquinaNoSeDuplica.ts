import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * EL COBRO CON MÁQUINA NO SE DUPLICA NI SE PIERDE (PRD del cobro integrado, M0).
 *
 * Aditiva: columnas nuevas, todas nullable o con default, e índices.
 *
 * - `sucursal_id`, `caja_id`, `usuario_id` (M0-RF5): dónde, en qué caja y quién.
 * - `version` (M0-RF4): toda escritura de un intento es un UPDATE condicionado
 *   a la versión leída. Dos consultas a la vez que ven "aprobado" ya no
 *   publican dos aprobados.
 * - `codigo_autorizacion` y `tarjeta_*`: lo que el voucher dice, para la caja
 *   y el papel. La columna jsonb `autorizacion` sigue guardando la respuesta
 *   cruda del proveedor.
 * - `consultado_en`: para no preguntarle al proveedor más seguido de lo que
 *   permite (NF-4).
 * - `resuelto_en`, `venta_revisada_en`, `sin_venta_desde` (M0-RF6): el barrido
 *   revisa una vez cada aprobado y manda a la bandeja los que quedaron sin
 *   venta.
 * - `medio_pago` deja de ser obligatorio: en Mercado Pago el medio lo elige el
 *   cliente en la máquina, y guardar lo que "marcó el cajero" era inventarlo.
 *
 * EL ÍNDICE QUE IMPORTA (M0-RF3): una venta no puede tener dos cobros vivos,
 * ni uno vivo y otro aprobado. Es la última palabra cuando el cajero aprieta
 * dos veces o dos pantallas cobran la misma venta: la base deja pasar uno.
 * Si la base ya tuviera dos para la misma venta, la migración se detiene y lo
 * dice (la versión anterior sigue atendiendo): esos cobros se resuelven a mano,
 * mirando qué pasó en la máquina, antes de volver a desplegar.
 */
const OCUPAN_LA_VENTA = `('pendiente', 'en_terminal', 'sin_respuesta', 'expirado', 'aprobado')`;

export class ElCobroConMaquinaNoSeDuplica1785600000000 implements MigrationInterface {
  name = 'ElCobroConMaquinaNoSeDuplica1785600000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "pagos_intentos_pos"
        ADD COLUMN IF NOT EXISTS "sucursal_id" uuid,
        ADD COLUMN IF NOT EXISTS "caja_id" uuid,
        ADD COLUMN IF NOT EXISTS "usuario_id" uuid,
        ADD COLUMN IF NOT EXISTS "version" integer NOT NULL DEFAULT 0,
        ADD COLUMN IF NOT EXISTS "codigo_autorizacion" varchar(64),
        ADD COLUMN IF NOT EXISTS "tarjeta_marca" varchar(30),
        ADD COLUMN IF NOT EXISTS "tarjeta_ultimos4" varchar(4),
        ADD COLUMN IF NOT EXISTS "tarjeta_tipo" varchar(10),
        ADD COLUMN IF NOT EXISTS "consultado_en" timestamptz,
        ADD COLUMN IF NOT EXISTS "resuelto_en" timestamptz,
        ADD COLUMN IF NOT EXISTS "venta_revisada_en" timestamptz,
        ADD COLUMN IF NOT EXISTS "sin_venta_desde" timestamptz
    `);
    await queryRunner.query(`ALTER TABLE "pagos_intentos_pos" ALTER COLUMN "medio_pago" DROP NOT NULL`);

    const repetidas = (await queryRunner.query(`
      SELECT "tenant_id", "venta_id", COUNT(*)::int AS "cobros"
        FROM "pagos_intentos_pos"
       WHERE "venta_id" IS NOT NULL AND "estado" IN ${OCUPAN_LA_VENTA}
       GROUP BY "tenant_id", "venta_id"
      HAVING COUNT(*) > 1
    `)) as Array<{ tenant_id: string; venta_id: string; cobros: number }>;
    if (repetidas.length > 0) {
      const detalle = repetidas.map((fila) => `negocio ${fila.tenant_id}, venta ${fila.venta_id}: ${fila.cobros} cobros`);
      throw new Error(
        `Hay ventas con más de un cobro con máquina vivo o aprobado. Resuélvelos a mano antes de migrar: ${detalle.join('; ')}`,
      );
    }

    await queryRunner.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS "UQ_pagos_intento_vivo_o_aprobado_por_venta"
        ON "pagos_intentos_pos" ("tenant_id", "venta_id")
        WHERE "venta_id" IS NOT NULL AND "estado" IN ${OCUPAN_LA_VENTA}
    `);
    // El aviso de Mercado Pago llega con el order id y sin negocio.
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "idx_pagos_intentos_referencia"
        ON "pagos_intentos_pos" ("referencia_proveedor")
        WHERE "referencia_proveedor" IS NOT NULL
    `);
    // El barrido de cada minuto: los vivos de todos los negocios, y los aprobados por revisar.
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "idx_pagos_intentos_vivos"
        ON "pagos_intentos_pos" ("creado")
        WHERE "estado" IN ('pendiente', 'en_terminal', 'sin_respuesta', 'expirado')
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "idx_pagos_intentos_aprobados_por_revisar"
        ON "pagos_intentos_pos" ("resuelto_en")
        WHERE "estado" = 'aprobado' AND "venta_id" IS NOT NULL AND "venta_revisada_en" IS NULL
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX IF EXISTS "idx_pagos_intentos_aprobados_por_revisar"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "idx_pagos_intentos_vivos"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "idx_pagos_intentos_referencia"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "UQ_pagos_intento_vivo_o_aprobado_por_venta"`);
    // El código anterior no conoce `sin_respuesta` ni un medio vacío. Se llevan
    // a lo más cercano que sí conoce: `expirado` también es "no terminó, se
    // sigue preguntando", y débito era lo que mandaba la caja sin elegir.
    await queryRunner.query(`UPDATE "pagos_intentos_pos" SET "estado" = 'expirado' WHERE "estado" = 'sin_respuesta'`);
    await queryRunner.query(`UPDATE "pagos_intentos_pos" SET "medio_pago" = 'debito' WHERE "medio_pago" IS NULL`);
    await queryRunner.query(`ALTER TABLE "pagos_intentos_pos" ALTER COLUMN "medio_pago" SET NOT NULL`);
    await queryRunner.query(`
      ALTER TABLE "pagos_intentos_pos"
        DROP COLUMN IF EXISTS "sin_venta_desde",
        DROP COLUMN IF EXISTS "venta_revisada_en",
        DROP COLUMN IF EXISTS "resuelto_en",
        DROP COLUMN IF EXISTS "consultado_en",
        DROP COLUMN IF EXISTS "tarjeta_tipo",
        DROP COLUMN IF EXISTS "tarjeta_ultimos4",
        DROP COLUMN IF EXISTS "tarjeta_marca",
        DROP COLUMN IF EXISTS "codigo_autorizacion",
        DROP COLUMN IF EXISTS "version",
        DROP COLUMN IF EXISTS "usuario_id",
        DROP COLUMN IF EXISTS "caja_id",
        DROP COLUMN IF EXISTS "sucursal_id"
    `);
  }
}
