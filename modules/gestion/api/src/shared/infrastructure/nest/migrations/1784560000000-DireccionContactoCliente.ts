import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * La dirección de ENTREGA del cliente, separada de la de la factura.
 *
 * El agregado `Cliente` modela las dos desde el principio: `direccion` es la
 * fiscal (la que se imprime en la factura) y `datosContacto.direccion` es a
 * dónde se le lleva la mercadería. Pero la tabla tenía una sola columna, así
 * que el adapter guardaba la fiscal y DESCARTABA la de contacto sin avisar: el
 * que cargaba "Bodega Los Aromos 55" la veía en el formulario, guardaba, y al
 * volver a abrir la ficha no estaba.
 *
 * Nullable y sin default: los clientes existentes quedan sin dirección de
 * entrega, que es exactamente lo que tenían (nunca se llegó a guardar ninguna).
 *
 * `IF NOT EXISTS` porque la columna puede haberse agregado a mano en un entorno
 * de desarrollo antes de que la migración corriera; así aplicarla igual es
 * inofensivo en vez de abortar la tanda entera.
 */
export class DireccionContactoCliente1784560000000 implements MigrationInterface {
  name = 'DireccionContactoCliente1784560000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "clientes_clientes" ADD COLUMN IF NOT EXISTS "direccion_contacto" character varying(255)`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "clientes_clientes" DROP COLUMN IF EXISTS "direccion_contacto"`);
  }
}
