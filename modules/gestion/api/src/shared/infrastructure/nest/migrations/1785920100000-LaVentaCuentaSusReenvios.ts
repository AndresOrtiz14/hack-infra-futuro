import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * LA VENTA CUENTA CUÁNTAS VECES SE VOLVIÓ A MANDAR AL SII SIN CAMBIOS (ventas),
 * desde el 19-10-2026.
 *
 * Una venta que el SII rechazó se puede volver a mandar igual que antes hasta
 * dos veces (decisión del 18-10): cada envío gasta un folio, y mandar lo mismo
 * suele volver con el mismo rechazo. Este contador es lo que pone el tope.
 *
 * Solo agrega una columna con valor por defecto 0: no puede chocar con datos.
 */
export class LaVentaCuentaSusReenvios1785920100000 implements MigrationInterface {
  name = 'LaVentaCuentaSusReenvios1785920100000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "comprobantes_venta" ADD COLUMN IF NOT EXISTS "reenvios_sin_cambios" smallint NOT NULL DEFAULT 0`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "comprobantes_venta" DROP COLUMN IF EXISTS "reenvios_sin_cambios"`);
  }
}
