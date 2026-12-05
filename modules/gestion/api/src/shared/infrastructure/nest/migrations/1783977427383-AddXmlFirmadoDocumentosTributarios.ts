import { MigrationInterface, QueryRunner } from "typeorm";

export class AddXmlFirmadoDocumentosTributarios1783977427383 implements MigrationInterface {
    name = 'AddXmlFirmadoDocumentosTributarios1783977427383'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "documentos_tributarios" ADD "xml_firmado" text`);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "documentos_tributarios" DROP COLUMN "xml_firmado"`);
    }

}
