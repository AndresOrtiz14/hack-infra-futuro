import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * EL REPARTIDOR COBRA EN LA PUERTA.
 *
 * Era el peor agujero de la distribuidora: la ruta marcaba "entregado" y no
 * había dónde decir que cobró ni con qué, así que la plata del día viajaba en
 * un cuaderno al lado del camión, que es exactamente lo que el sistema venía a
 * reemplazar. Sin esto, al volver nadie podía contar el cajón contra nada.
 */
export class CobroEnLaPuerta1784970000000 implements MigrationInterface {
  name = 'CobroEnLaPuerta1784970000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "despacho_rutas_paradas"
         ADD COLUMN IF NOT EXISTS "cobrado" integer,
         ADD COLUMN IF NOT EXISTS "medio_pago" varchar(20)`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "despacho_rutas_paradas"
         DROP COLUMN IF EXISTS "cobrado",
         DROP COLUMN IF EXISTS "medio_pago"`,
    );
  }
}
