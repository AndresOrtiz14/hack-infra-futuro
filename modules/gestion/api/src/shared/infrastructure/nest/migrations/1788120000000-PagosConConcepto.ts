import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * LOS ADICIONALES SALEN EN "MIS PAGOS" (09-11-2026).
 *
 * Se anotan en la misma tabla que los pagos del plan, con un concepto que los
 * distingue. Todo lo que ya está ahí es del plan.
 */
export class PagosConConcepto1788120000000 implements MigrationInterface {
  name = 'PagosConConcepto1788120000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE tenancy_pagos_del_plan ADD COLUMN concepto varchar(20) NOT NULL DEFAULT 'plan'`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DELETE FROM tenancy_pagos_del_plan WHERE concepto = 'adicionales'`);
    await queryRunner.query(`ALTER TABLE tenancy_pagos_del_plan DROP COLUMN concepto`);
  }
}
