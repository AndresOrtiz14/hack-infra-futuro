import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Si cada compra recalcula sola el costo del producto.
 *
 * Desde que la factura del proveedor recalcula el costo por promedio ponderado,
 * el costo se mueve sin que nadie lo toque. Para la mayoría eso es exactamente
 * lo que hace falta: hasta ahora el costo se escribía una vez a mano y nadie lo
 * volvía a mirar, así que el margen de los reportes comparaba una venta de hoy
 * contra un costo de hace meses.
 *
 * Pero hay negocios que administran el costo a mano —le suman el flete, o lo
 * dejan fijo por temporada— y para esos una compra que les pisa el número es un
 * estorbo. De ahí el interruptor.
 *
 * VA COMO CAMPO DE CONFIGURACIÓN Y NO COMO MÓDULO DEL CATÁLOGO. Apagar un
 * módulo en Configuración no cierra ningún endpoint: el guard mira los permisos
 * del usuario, no los módulos del negocio. Un módulo acá sería un interruptor
 * que parece que apaga algo y no apaga nada.
 *
 * TRUE por defecto: un costo que no se actualiza nunca es la razón por la que
 * el margen era ficción, y el que quiera manejarlo a mano lo apaga una vez.
 */
export class ElCostoLoActualizaLaCompra1785300000000 implements MigrationInterface {
  name = 'ElCostoLoActualizaLaCompra1785300000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "tenancy_configuraciones"
         ADD COLUMN IF NOT EXISTS "el_costo_lo_actualiza_la_compra" boolean NOT NULL DEFAULT true`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "tenancy_configuraciones"
         DROP COLUMN IF EXISTS "el_costo_lo_actualiza_la_compra"`,
    );
  }
}
