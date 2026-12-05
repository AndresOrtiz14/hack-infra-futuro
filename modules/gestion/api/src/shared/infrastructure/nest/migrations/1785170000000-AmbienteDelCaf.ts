import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * DE QUÉ SII VIENEN ESTOS FOLIOS: de las pruebas o del de verdad.
 *
 * El SII tiene dos mundos separados y sus folios NO son intercambiables: un CAF
 * autorizado en certificación no sirve para emitir en serio, y al revés
 * tampoco. La tabla no guardaba esa distinción.
 *
 * Lo que eso habilitaba, y por eso esta migración existe: un negocio prueba en
 * certificación, se le cargan folios, y el día que pasa a producción esos
 * folios de mentira siguen ahí, vigentes y con saldo. `cafVigentePara` toma el
 * primero que sirva y no tiene con qué distinguirlos, así que cada boleta sale
 * firmada con un folio de prueba: rechazada por el SII, y con el papel ya
 * entregado al cliente.
 *
 * TODO LO QUE YA EXISTE QUEDA COMO CERTIFICACIÓN, que es lo seguro: cualquier
 * CAF anterior a este cambio se cargó mientras el sistema no emitía de verdad,
 * y marcarlo así lo deja fuera del alcance de producción. El error de este lado
 * es que haya que volver a pedir folios; el del otro es emitir documentos
 * inválidos a nombre de un contribuyente.
 *
 * Se guarda el NOMBRE y no el número: esta columna se lee en medio de un
 * problema, y "certificacion" dice lo que dice mientras que "0" hay que ir a
 * buscarlo.
 */
export class AmbienteDelCaf1785170000000 implements MigrationInterface {
  name = 'AmbienteDelCaf1785170000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "cafs"
         ADD COLUMN IF NOT EXISTS "ambiente" character varying(20) NOT NULL DEFAULT 'certificacion'`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "cafs" DROP COLUMN IF EXISTS "ambiente"`);
  }
}
