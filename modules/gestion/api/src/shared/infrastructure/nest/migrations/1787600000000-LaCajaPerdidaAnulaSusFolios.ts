import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * LOS FOLIOS DE UNA CAJA PERDIDA SE ANULAN (fiscal), desde el 30-10-2026.
 *
 * Lo que una caja instalada apartó y nunca usó no vuelve al lote. Si el
 * computador se pierde o se reinstala, esos números quedan colgando: quien
 * administra la boleta electrónica los anula desde Configuración, y desde ahí
 * ninguna venta los puede tomar. `anulado_en` dice cuándo; null es que el
 * folio sigue valiendo.
 *
 * Solo agrega una columna que admite null: el servidor de antes no la lee ni
 * la escribe, y las filas que ya existen quedan como estaban (sin anular).
 */
export class LaCajaPerdidaAnulaSusFolios1787600000000 implements MigrationInterface {
  name = 'LaCajaPerdidaAnulaSusFolios1787600000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "fiscal_folios_de_la_caja" ADD COLUMN IF NOT EXISTS "anulado_en" timestamptz`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "fiscal_folios_de_la_caja" DROP COLUMN IF EXISTS "anulado_en"`);
  }
}
