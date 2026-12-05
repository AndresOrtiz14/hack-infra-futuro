import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * LA PONDERACIÓN QUE NO MOVIÓ EL COSTO TAMBIÉN TIENE QUE DEJAR SU MARCA.
 *
 * La escena que lo obliga (revisión adversaria del 25-08, hallazgo alto de
 * stock): la factura F1 trae harina AL MISMO PRECIO del costo vigente — el caso
 * más común, mismo proveedor y misma lista. La entrada de stock commitea, la
 * ponderación corre, no hay cambio que escribir... y salía sin dejar el renglón
 * del historial, que es JUSTAMENTE la marca de idempotencia. Después, otra
 * compra mueve el costo, y la reentrega tardía de F1 (el evento quedó pendiente
 * porque otra línea de la misma factura falló) vuelve a ponderar: ahora con el
 * saldo previo histórico de F1 y su precio viejo contra el costo NUEVO, y lo
 * pisa. Es la reentrega-tardía-que-aplica-dos-veces que la migración
 * 1785420000000 dice haber eliminado.
 *
 * El arreglo es que el renglón se escriba SIEMPRE que la entrada se aplique,
 * cambie o no el costo. Para que esos renglones no ensucien el historial que el
 * comerciante lee ("¿quién movió el costo?"), se marcan con `sin_cambio`: son
 * la constancia de que la compra ya se ponderó, no un cambio de costo. Una
 * lectura del historial filtra `WHERE NOT sin_cambio`.
 *
 * Aditiva y con default: las filas viejas quedan como cambios de verdad, que es
 * lo que son.
 */
export class LaPonderacionSinCambioTambienDejaMarca1785445000000 implements MigrationInterface {
  name = 'LaPonderacionSinCambioTambienDejaMarca1785445000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "catalogo_historial_costos"
         ADD COLUMN IF NOT EXISTS "sin_cambio" boolean NOT NULL DEFAULT false`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "catalogo_historial_costos" DROP COLUMN IF EXISTS "sin_cambio"`,
    );
  }
}
