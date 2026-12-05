import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * LA NOTA DE CRÉDITO DEL PROVEEDOR (compras), desde el 19-10-2026.
 *
 * La nota se guarda en `compras_facturas` con `tipo_documento = 'nota_credito'`
 * y estado `aplicada` (las dos columnas ya son texto: no cambian). Le faltaban:
 *
 * - `factura_referencia_id`: la factura que corrige, para rebajarle la deuda.
 * - `devuelve_mercaderia`: si la mercadería volvió al proveedor (sale del
 *   stock) o la nota solo rebaja el precio.
 *
 * Solo agrega columnas: una que admite vacío y otra con valor por defecto, así
 * que las compras que ya existen quedan como estaban y nada puede abortar.
 */
export class LaNotaDeCreditoDelProveedor1785900100000 implements MigrationInterface {
  name = 'LaNotaDeCreditoDelProveedor1785900100000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "compras_facturas" ADD COLUMN IF NOT EXISTS "factura_referencia_id" uuid`);
    await queryRunner.query(
      `ALTER TABLE "compras_facturas" ADD COLUMN IF NOT EXISTS "devuelve_mercaderia" boolean NOT NULL DEFAULT false`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "compras_facturas" DROP COLUMN IF EXISTS "devuelve_mercaderia"`);
    await queryRunner.query(`ALTER TABLE "compras_facturas" DROP COLUMN IF EXISTS "factura_referencia_id"`);
  }
}
