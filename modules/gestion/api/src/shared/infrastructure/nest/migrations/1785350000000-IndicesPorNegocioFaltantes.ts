import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Los siete índices por negocio que faltaban (auditoría del 24-08): siete
 * tablas llevan `tenant_id` en cada fila y ninguna tenía un índice que
 * arrancara por él, así que toda consulta filtrada por negocio las recorría
 * enteras. Con nueve negocios no se nota; con noventa, cada pantalla que las
 * lista paga la tabla completa.
 *
 * La segunda columna de cada índice es la consulta caliente real de esa
 * tabla (el orden del listado), no un adorno: un índice (tenant_id) pelado
 * igual obligaría a ordenar aparte.
 *
 * Todo aditivo e idempotente (IF NOT EXISTS): esta migración no toca datos.
 */
export class IndicesPorNegocioFaltantes1785350000000 implements MigrationInterface {
  name = 'IndicesPorNegocioFaltantes1785350000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // Gastos: la pantalla lista "los gastos del mes" del negocio.
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "idx_compras_gastos_tenant_fecha" ON "compras_gastos" ("tenant_id", "fecha")`,
    );
    // Auditoría: se lee "qué pasó en este negocio, lo último primero".
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "idx_identidad_auditoria_tenant_fecha" ON "identidad_auditoria" ("tenant_id", "occurred_on")`,
    );
    // Tokens de correo: se buscan por hash (ya indexado), pero la limpieza y
    // el listado administrativo van por negocio.
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "idx_identidad_tokens_correo_tenant" ON "identidad_tokens_correo" ("tenant_id")`,
    );
    // Usuarios: el login y toda pantalla de equipo arrancan por el negocio.
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "idx_identidad_usuarios_tenant" ON "identidad_usuarios" ("tenant_id")`,
    );
    // Outbox: el listado genérico por negocio, en orden de llegada.
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "idx_outbox_events_tenant_creado" ON "outbox_events" ("tenant_id", "created_at")`,
    );
    // La bandeja de fracasados: WHERE tenant + fracasado_en IS NOT NULL,
    // ordenada del último fracaso hacia atrás. Parcial porque lo normal es
    // que casi ninguna fila esté fracasada.
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "idx_outbox_events_tenant_fracasados" ON "outbox_events" ("tenant_id", "fracasado_en" DESC) WHERE "fracasado_en" IS NOT NULL`,
    );
    // Comandas: el salón y la cocina listan "las comandas abiertas de este
    // negocio" todo el día.
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "idx_restaurant_comandas_tenant_estado" ON "restaurant_comandas" ("tenant_id", "estado")`,
    );
    // Dominios: la resolución inversa (qué dominios tiene este negocio).
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "idx_tenancy_dominios_tenant" ON "tenancy_dominios" ("tenant_id")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX IF EXISTS "idx_tenancy_dominios_tenant"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "idx_restaurant_comandas_tenant_estado"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "idx_outbox_events_tenant_fracasados"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "idx_outbox_events_tenant_creado"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "idx_identidad_usuarios_tenant"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "idx_identidad_tokens_correo_tenant"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "idx_identidad_auditoria_tenant_fecha"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "idx_compras_gastos_tenant_fecha"`);
  }
}
