import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * EL CERTIFICADO RECUERDA HASTA QUÉ AVISO DE VENCIMIENTO SE LE DIO (01-12-2026).
 *
 * El aviso de "tu certificado vence pronto" se manda una vez por peldaño (60,
 * 30, 15 y 7 días). El peldaño ya avisado vivía solo en memoria y se perdía en
 * cada lectura de la base, así que la revisión diaria lo volvía a mandar todos
 * los días, unos 58 días seguidos. Es la misma columna que ya tienen los CAF.
 *
 * Nullable y sin valor: `null` es "todavía no se avisó nada", que es lo que
 * pasa hoy en todas las filas. Puede que el primer día después de aplicarla
 * llegue un aviso más (el del peldaño en que va), y desde ahí ninguno repetido.
 */
export class ElCertificadoRecuerdaSuUltimoAviso1788182300000 implements MigrationInterface {
  name = 'ElCertificadoRecuerdaSuUltimoAviso1788182300000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE certificados_digitales ADD COLUMN ultimo_nivel_notificado integer NULL`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE certificados_digitales DROP COLUMN ultimo_nivel_notificado`);
  }
}
