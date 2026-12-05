import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * LOS ADICIONALES SE COBRAN (08-11-2026).
 *
 * Lo que baja se programa en el negocio, porque dura hasta el fin de lo pagado.
 * La tabla lleva el cobro mensual de los adicionales de quien paga el plan por
 * año: uno por negocio y período, con una referencia que nunca cobra dos veces.
 */
export class LosAdicionalesSeCobran1788110000000 implements MigrationInterface {
  name = 'LosAdicionalesSeCobran1788110000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE tenancy_tenants
        ADD COLUMN adicionales_proximos jsonb,
        ADD COLUMN adicionales_bajan_el timestamptz
    `);
    await queryRunner.query(`
      CREATE TABLE suscripciones_cobros_de_adicionales (
        id uuid PRIMARY KEY,
        tenant_id uuid NOT NULL,
        periodo_desde date NOT NULL,
        monto int NOT NULL,
        referencia varchar(45) NOT NULL,
        estado varchar(20) NOT NULL,
        intentos int NOT NULL DEFAULT 0,
        orden_de_pago varchar(100),
        ultimo_intento_el timestamptz,
        creado_el timestamptz NOT NULL,
        actualizado_el timestamptz NOT NULL
      )
    `);
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_cobro_de_adicionales_por_periodo" ON suscripciones_cobros_de_adicionales (tenant_id, periodo_desde)`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_cobro_de_adicionales_referencia" ON suscripciones_cobros_de_adicionales (referencia)`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE suscripciones_cobros_de_adicionales`);
    await queryRunner.query(`
      ALTER TABLE tenancy_tenants
        DROP COLUMN adicionales_proximos,
        DROP COLUMN adicionales_bajan_el
    `);
  }
}
