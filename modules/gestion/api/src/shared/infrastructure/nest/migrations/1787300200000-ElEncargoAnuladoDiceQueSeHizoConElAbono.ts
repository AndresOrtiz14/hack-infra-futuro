import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * EL ENCARGO ANULADO DICE QUÉ SE HIZO CON EL ABONO (ventas), desde el 24-10-2026.
 *
 * Se anulaba con "el negocio se queda con el abono" y después se podía volver
 * a anular con "devolver": la plata salía de la caja sin que la bitácora lo
 * dijera. `abono_al_anular` guarda la decisión ('devuelto', 'retenido' o
 * 'sin_decir'): el reintento de la misma decisión contesta lo mismo, y otra
 * decisión sobre un encargo ya anulado se rechaza. NULL en los anulados de
 * antes, que ya no se vuelven a anular.
 *
 * Solo agrega una columna que acepta vacío: no puede chocar con datos.
 */
export class ElEncargoAnuladoDiceQueSeHizoConElAbono1787300200000 implements MigrationInterface {
  name = 'ElEncargoAnuladoDiceQueSeHizoConElAbono1787300200000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "ventas_encargos" ADD COLUMN IF NOT EXISTS "abono_al_anular" varchar(12)`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "ventas_encargos" DROP COLUMN IF EXISTS "abono_al_anular"`);
  }
}
