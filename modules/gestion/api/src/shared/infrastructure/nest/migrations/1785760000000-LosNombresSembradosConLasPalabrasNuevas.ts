import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * LOS NOMBRES QUE EL SISTEMA SEMBRÓ, CON LAS PALABRAS NUEVAS (18-10-2026).
 *
 * El 17-10 se unificó el vocabulario del sistema y el código ya siembra los
 * nombres nuevos. Pero los negocios que ya existían quedaron con los viejos, y
 * los ven todos los días: la cuenta "Transbank por cobrar" en Caja (aunque el
 * negocio cobre con Mercado Pago), el local "Casa matriz" y el usuario
 * "Admin de …". Esta migración los pone al día.
 *
 * Solo toca lo que el sistema sembró y nadie cambió: cada UPDATE pide el nombre
 * EXACTO de fábrica (y el tipo, en la cuenta). Si el dueño le puso otro nombre,
 * se respeta. No hay índice único por nombre en ninguna de las tres tablas, así
 * que no puede abortar; igual el local se salta si el negocio ya tiene otro
 * llamado "Local principal", para no dejar dos iguales. En producción, al
 * 18-10: 3 cuentas, 3 locales y 3 usuarios, sin ningún choque.
 *
 * Lo ya grabado en el historial (conceptos de movimientos como "Abono
 * Transbank") no se reescribe: es lo que pasó, con las palabras de ese día. El
 * front lo traduce al mostrarlo.
 */
export class LosNombresSembradosConLasPalabrasNuevas1785760000000 implements MigrationInterface {
  name = 'LosNombresSembradosConLasPalabrasNuevas1785760000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `UPDATE "tesoreria_cajas" SET "nombre" = 'Máquina de tarjetas por cobrar'
        WHERE "nombre" = 'Transbank por cobrar' AND "tipo" = 'billetera_digital' AND "sucursal_id" IS NULL`,
    );
    await queryRunner.query(
      `UPDATE "tenancy_sucursales" s SET "nombre" = 'Local principal'
        WHERE s."nombre" = 'Casa matriz' AND s."es_casa_matriz" = true
          AND NOT EXISTS (
            SELECT 1 FROM "tenancy_sucursales" o
             WHERE o."tenant_id" = s."tenant_id" AND o."nombre" = 'Local principal'
          )`,
    );
    await queryRunner.query(
      `UPDATE "identidad_usuarios" SET "nombre" = 'Administrador de ' || substr("nombre", length('Admin de ') + 1)
        WHERE "nombre" LIKE 'Admin de %'`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `UPDATE "tesoreria_cajas" SET "nombre" = 'Transbank por cobrar'
        WHERE "nombre" = 'Máquina de tarjetas por cobrar' AND "tipo" = 'billetera_digital' AND "sucursal_id" IS NULL`,
    );
    await queryRunner.query(
      `UPDATE "tenancy_sucursales" SET "nombre" = 'Casa matriz'
        WHERE "nombre" = 'Local principal' AND "es_casa_matriz" = true`,
    );
    await queryRunner.query(
      `UPDATE "identidad_usuarios" SET "nombre" = 'Admin de ' || substr("nombre", length('Administrador de ') + 1)
        WHERE "nombre" LIKE 'Administrador de %'`,
    );
  }
}
