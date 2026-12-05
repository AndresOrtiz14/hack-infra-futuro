import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * CADA UNO LEE SUS AVISOS, Y CADA AVISO LE LLEGA A QUIEN CORRESPONDE (19-10-2026).
 *
 * Antes "leído" era una sola marca por aviso: el cajero apretaba "Marcar todas"
 * y el aviso de que el certificado vencía, o de que se cobró con tarjeta sin
 * hacer la venta, desaparecía también de la campana del dueño.
 *
 * - `notificaciones_lecturas`: quién leyó qué y cuándo. Una fila por persona y
 *   aviso; borrar el aviso borra sus lecturas.
 * - `solo_administradores`: lo fiscal y lo de plata no lo ve el cajero. Se
 *   rellena por tipo para los avisos que ya existen, con la misma lista que usa
 *   el código (`TipoNotificacion.esDeAdministracion`).
 * - `sucursal_id`: el aviso de un local (caja sin cerrar, stock bajo) se ve en
 *   ese local o mirando todos. Los que ya existen quedan sin local: se ven en
 *   todos, como hasta hoy.
 *
 * La columna `leida` se queda: lo que ya estaba marcado como leído sigue leído
 * para todos (no hay cómo saber quién lo leyó), y el código nuevo ya no la
 * escribe. Solo agrega; no hay nada que pueda chocar con datos reales.
 */
export class CadaUnoLeeSusAvisos1785910000000 implements MigrationInterface {
  name = 'CadaUnoLeeSusAvisos1785910000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "notificaciones_lecturas" (
        "notificacion_id" uuid NOT NULL,
        "usuario_id" uuid NOT NULL,
        "tenant_id" uuid NOT NULL,
        "leida_en" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_notificaciones_lecturas" PRIMARY KEY ("notificacion_id", "usuario_id"),
        CONSTRAINT "FK_notificaciones_lecturas_notificacion" FOREIGN KEY ("notificacion_id")
          REFERENCES "notificaciones_notificaciones" ("id") ON DELETE CASCADE
      )`);
    await queryRunner.query(
      `CREATE INDEX "idx_notificaciones_lecturas_usuario" ON "notificaciones_lecturas" ("tenant_id", "usuario_id")`,
    );
    await queryRunner.query(
      `ALTER TABLE "notificaciones_notificaciones" ADD COLUMN "solo_administradores" boolean NOT NULL DEFAULT false`,
    );
    await queryRunner.query(`ALTER TABLE "notificaciones_notificaciones" ADD COLUMN "sucursal_id" uuid`);
    await queryRunner.query(
      `UPDATE "notificaciones_notificaciones" SET "solo_administradores" = true
        WHERE "tipo" IN ('caf_por_vencer', 'certificado_por_vencer', 'folios_por_acabarse', 'folios_pedidos_solos',
                         'pedido_de_folios_fallido', 'trial_por_vencer', 'cobro_registrado', 'cobro_rechazado',
                         'cobro_anual_por_venir', 'cobro_sin_venta')`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "notificaciones_notificaciones" DROP COLUMN "sucursal_id"`);
    await queryRunner.query(`ALTER TABLE "notificaciones_notificaciones" DROP COLUMN "solo_administradores"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "idx_notificaciones_lecturas_usuario"`);
    await queryRunner.query(`DROP TABLE "notificaciones_lecturas"`);
  }
}
