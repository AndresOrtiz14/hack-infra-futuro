import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * EL ENCARGO ACEPTA OTRO ABONO (ventas), desde el 19-10-2026.
 *
 * "Vuelvo el jueves con otros diez mil": hasta acá el abono se dejaba una sola
 * vez, al tomar el encargo. El monto se sigue sumando en `senia`; esta columna
 * guarda solo las claves de los abonos posteriores, para que el reintento por
 * señal cortada no sume dos veces el mismo.
 *
 * Solo agrega una columna con valor por defecto: no toca filas ni puede chocar
 * con datos existentes.
 */
export class ElEncargoAceptaOtroAbono1785830500000 implements MigrationInterface {
  name = 'ElEncargoAceptaOtroAbono1785830500000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "ventas_encargos" ADD COLUMN "claves_de_abono" jsonb NOT NULL DEFAULT '[]'`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "ventas_encargos" DROP COLUMN "claves_de_abono"`);
  }
}
