import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * CADA DOCUMENTO CUENTA APARTE LOS RECHAZOS DEL SOBRE ENTERO (fiscal), desde
 * el 02-12-2026 (R1.4 del repaso fiscal).
 *
 * `intentos_de_subida` juntaba dos cosas: lo que falló antes de llegar al SII
 * (firmar, subir) y las veces que el SII rechazó el sobre entero. Nunca volvía
 * a cero, así que una boleta que falló tres veces al firmar y después salió
 * quedaba rechazada al primer rechazo del sobre. Ahora `intentos_de_subida`
 * vuelve a cero cuando el SII recibe el documento, y el tope del sobre
 * rechazado se cuenta en esta columna.
 *
 * Solo agrega una columna que admite vacío y sin índice: no puede chocar con
 * datos. Los documentos de antes quedan en vacío, que se lee como cero.
 */
export class ElDocumentoCuentaLosRechazosDelSobreEntero1788195600000 implements MigrationInterface {
  name = 'ElDocumentoCuentaLosRechazosDelSobreEntero1788195600000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "documentos_tributarios" ADD COLUMN IF NOT EXISTS "rechazos_del_sobre_entero" integer`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "documentos_tributarios" DROP COLUMN IF EXISTS "rechazos_del_sobre_entero"`);
  }
}
