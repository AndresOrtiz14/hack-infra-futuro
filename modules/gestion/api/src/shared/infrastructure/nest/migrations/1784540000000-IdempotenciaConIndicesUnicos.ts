import { MigrationInterface, QueryRunner } from "typeorm";

/**
 * Convierte dos guardas de idempotencia de promesa en garantía.
 *
 * EL PROBLEMA: todo el sistema evita duplicar efectos con el mismo patrón —
 * cada movimiento lleva un `referencia_id` derivado del documento que lo
 * originó y el caso de uso pregunta `existeConReferencia(...)` antes de
 * escribir. Eso es leer-y-después-escribir, sin lock: entre el SELECT y el
 * INSERT hay una ventana, y desde que el poller del outbox corre de verdad
 * (28-jul) hay dos procesos escribiendo — el poller cada 30 s y el request.
 * Si los dos entran en esa ventana, los dos leen "no existe" y los dos
 * escriben. El índice que ya había es `btree` común: hace rápido BUSCAR, no
 * hace VERDADERA la regla.
 *
 * POR QUÉ SOLO ESTAS DOS TABLAS:
 * - `inventario_movimientos`: `TypeOrmStockRepository.guardar` mete lock
 *   pesimista + saldo + movimientos + outbox en UNA transacción, así que al
 *   rechazar el duplicado se revierte también el saldo. El índice completa el
 *   arreglo.
 * - `documentos_tributarios`: mismo caso (documento + outbox en una
 *   transacción) y encima es una sola fila. Acá el duplicado cuesta un folio
 *   quemado y dos documentos ante el SII por una venta.
 * - `tesoreria_movimientos_caja` NO entra: ahí el saldo y su testigo del
 *   kardex se commitean por SEPARADO, así que el índice rechazaría la segunda
 *   fila del kardex con el saldo ya duplicado — el saldo quedaría mal y sin
 *   nada que lo explique. Primero hay que hacer atómica esa escritura.
 *
 * Los índices de inventario son PARCIALES porque `referencia_id` es nullable:
 * los movimientos manuales (ajustes desde la pantalla) no tienen documento de
 * origen y no deben competir entre sí. En Postgres varios NULL no colisionan en
 * un UNIQUE, pero el índice parcial lo deja explícito y no los indexa.
 *
 * Verificado antes de crear: 0 duplicados en `inventario_movimientos` y
 * `documentos_tributarios` vacía.
 */
export class IdempotenciaConIndicesUnicos1784540000000 implements MigrationInterface {
    name = 'IdempotenciaConIndicesUnicos1784540000000'

    public async up(queryRunner: QueryRunner): Promise<void> {
        // El btree común queda reemplazado por el único: cubre las mismas
        // consultas (mismo prefijo de columnas) y además garantiza la regla.
        await queryRunner.query(`DROP INDEX IF EXISTS "IDX_inventario_movimientos_tenant_referencia"`);
        await queryRunner.query(
            `CREATE UNIQUE INDEX "UQ_inventario_movimientos_tenant_referencia" ON "inventario_movimientos" ("tenant_id", "referencia_id") WHERE "referencia_id" IS NOT NULL`,
        );
        await queryRunner.query(
            `CREATE UNIQUE INDEX "UQ_documentos_tributarios_tenant_origen" ON "documentos_tributarios" ("tenant_id", "documento_origen_id")`,
        );
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`DROP INDEX "UQ_documentos_tributarios_tenant_origen"`);
        await queryRunner.query(`DROP INDEX "UQ_inventario_movimientos_tenant_referencia"`);
        await queryRunner.query(
            `CREATE INDEX "IDX_inventario_movimientos_tenant_referencia" ON "inventario_movimientos" ("tenant_id", "referencia_id")`,
        );
    }
}
