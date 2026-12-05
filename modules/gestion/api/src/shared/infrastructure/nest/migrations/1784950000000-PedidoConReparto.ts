import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * El pedido del barrio: entra por teléfono y sale con alguien.
 *
 * Los pedidos que había eran de distribuidora: van a un cliente con ficha y a
 * una fecha de entrega. El de la botillería es otro: lo pide alguien que no
 * está en ninguna ficha, dice su calle y corta, es para dentro de un rato y lo
 * lleva una persona en moto. Sin la dirección, el teléfono y quién lo lleva, el
 * reparto se seguía anotando en un papel al lado del teléfono.
 */
export class PedidoConReparto1784950000000 implements MigrationInterface {
  name = 'PedidoConReparto1784950000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "despacho_pedidos"
         ADD COLUMN IF NOT EXISTS "direccion_entrega" varchar(200),
         ADD COLUMN IF NOT EXISTS "telefono_contacto" varchar(40),
         ADD COLUMN IF NOT EXISTS "repartidor_id" uuid`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "despacho_pedidos"
         DROP COLUMN IF EXISTS "direccion_entrega",
         DROP COLUMN IF EXISTS "telefono_contacto",
         DROP COLUMN IF EXISTS "repartidor_id"`,
    );
  }
}
