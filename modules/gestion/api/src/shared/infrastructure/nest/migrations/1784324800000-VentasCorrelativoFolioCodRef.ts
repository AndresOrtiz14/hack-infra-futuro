import { MigrationInterface, QueryRunner } from "typeorm";

/**
 * El esquema de `InitSchema` quedó atrás respecto de las entidades ORM de
 * ventas: el dominio separó el número interno (`correlativo`, se asigna al
 * emitir el documento) del folio SII (`folio`, se estampa recién al congelar
 * el DTE) — son datos distintos con ciclos de vida distintos, pero la tabla
 * seguía modelando uno solo (`numero`). Además `notas_credito`/`notas_debito`
 * guardaban el motivo de corrección como texto libre (`tipo_correccion`)
 * en vez del código SII normalizado que exige el dominio (`cod_ref`,
 * 1 = anula, 2 = corrige texto, 3 = corrige montos).
 *
 * Esta migración:
 * - Renombra `numero` -> `correlativo` en las 3 tablas (mismo dato, mismo
 *   significado — sigue siendo el correlativo interno) y agrega `folio`
 *   integer NULL (nuevo, se llena al congelar).
 * - En notas_credito/notas_debito agrega `cod_ref`, lo backfillea desde
 *   `tipo_correccion` ('anula' -> 1, 'corrige_texto' -> 2, 'corrige_montos' -> 3;
 *   cualquier otro valor histórico -> 3 como fallback conservador, ya que
 *   "corrige montos" es el caso que más le importa a la reconciliación
 *   contable si el motivo original se perdió), lo deja NOT NULL, y elimina
 *   `tipo_correccion`.
 *
 * Se usan renames reales (no drop+add) para no perder datos ya cargados.
 */
export class VentasCorrelativoFolioCodRef1784324800000 implements MigrationInterface {
    name = 'VentasCorrelativoFolioCodRef1784324800000'

    public async up(queryRunner: QueryRunner): Promise<void> {
        // comprobantes_venta: numero -> correlativo, + folio
        await queryRunner.query(`ALTER TABLE "comprobantes_venta" RENAME COLUMN "numero" TO "correlativo"`);
        await queryRunner.query(`ALTER TABLE "comprobantes_venta" ADD "folio" integer`);

        // notas_credito: numero -> correlativo, + folio, tipo_correccion -> cod_ref
        await queryRunner.query(`ALTER TABLE "notas_credito" RENAME COLUMN "numero" TO "correlativo"`);
        await queryRunner.query(`ALTER TABLE "notas_credito" ADD "folio" integer`);
        await queryRunner.query(`ALTER TABLE "notas_credito" ADD "cod_ref" integer`);
        await queryRunner.query(`UPDATE "notas_credito" SET "cod_ref" = CASE "tipo_correccion"
            WHEN 'anula' THEN 1
            WHEN 'corrige_texto' THEN 2
            WHEN 'corrige_montos' THEN 3
            ELSE 3
        END`);
        await queryRunner.query(`ALTER TABLE "notas_credito" ALTER COLUMN "cod_ref" SET NOT NULL`);
        await queryRunner.query(`ALTER TABLE "notas_credito" DROP COLUMN "tipo_correccion"`);

        // notas_debito: mismo tratamiento que notas_credito
        await queryRunner.query(`ALTER TABLE "notas_debito" RENAME COLUMN "numero" TO "correlativo"`);
        await queryRunner.query(`ALTER TABLE "notas_debito" ADD "folio" integer`);
        await queryRunner.query(`ALTER TABLE "notas_debito" ADD "cod_ref" integer`);
        await queryRunner.query(`UPDATE "notas_debito" SET "cod_ref" = CASE "tipo_correccion"
            WHEN 'anula' THEN 1
            WHEN 'corrige_texto' THEN 2
            WHEN 'corrige_montos' THEN 3
            ELSE 3
        END`);
        await queryRunner.query(`ALTER TABLE "notas_debito" ALTER COLUMN "cod_ref" SET NOT NULL`);
        await queryRunner.query(`ALTER TABLE "notas_debito" DROP COLUMN "tipo_correccion"`);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        // notas_debito: revertir cod_ref -> tipo_correccion, quitar folio, correlativo -> numero
        await queryRunner.query(`ALTER TABLE "notas_debito" ADD "tipo_correccion" character varying(20)`);
        await queryRunner.query(`UPDATE "notas_debito" SET "tipo_correccion" = CASE "cod_ref"
            WHEN 1 THEN 'anula'
            WHEN 2 THEN 'corrige_texto'
            WHEN 3 THEN 'corrige_montos'
            ELSE 'corrige_montos'
        END`);
        await queryRunner.query(`ALTER TABLE "notas_debito" ALTER COLUMN "tipo_correccion" SET NOT NULL`);
        await queryRunner.query(`ALTER TABLE "notas_debito" DROP COLUMN "cod_ref"`);
        await queryRunner.query(`ALTER TABLE "notas_debito" DROP COLUMN "folio"`);
        await queryRunner.query(`ALTER TABLE "notas_debito" RENAME COLUMN "correlativo" TO "numero"`);

        // notas_credito: idem
        await queryRunner.query(`ALTER TABLE "notas_credito" ADD "tipo_correccion" character varying(20)`);
        await queryRunner.query(`UPDATE "notas_credito" SET "tipo_correccion" = CASE "cod_ref"
            WHEN 1 THEN 'anula'
            WHEN 2 THEN 'corrige_texto'
            WHEN 3 THEN 'corrige_montos'
            ELSE 'corrige_montos'
        END`);
        await queryRunner.query(`ALTER TABLE "notas_credito" ALTER COLUMN "tipo_correccion" SET NOT NULL`);
        await queryRunner.query(`ALTER TABLE "notas_credito" DROP COLUMN "cod_ref"`);
        await queryRunner.query(`ALTER TABLE "notas_credito" DROP COLUMN "folio"`);
        await queryRunner.query(`ALTER TABLE "notas_credito" RENAME COLUMN "correlativo" TO "numero"`);

        // comprobantes_venta: quitar folio, correlativo -> numero
        await queryRunner.query(`ALTER TABLE "comprobantes_venta" DROP COLUMN "folio"`);
        await queryRunner.query(`ALTER TABLE "comprobantes_venta" RENAME COLUMN "correlativo" TO "numero"`);
    }
}
