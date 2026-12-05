import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Lo que la bodega necesita del producto: el mínimo que se puede llevar y dónde
 * está guardado.
 *
 * Los dos en `null` para todo lo ya cargado: sin mínimo se vende de a uno, que
 * es como venía funcionando, y sin ubicación la ficha se ve igual que siempre.
 */
export class MinimoYUbicacion1785090000000 implements MigrationInterface {
  name = 'MinimoYUbicacion1785090000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "catalogo_productos"
         ADD COLUMN IF NOT EXISTS "minimo_de_venta" numeric(12,3),
         ADD COLUMN IF NOT EXISTS "ubicacion" varchar(60)`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "catalogo_productos"
         DROP COLUMN IF EXISTS "minimo_de_venta",
         DROP COLUMN IF EXISTS "ubicacion"`,
    );
  }
}
