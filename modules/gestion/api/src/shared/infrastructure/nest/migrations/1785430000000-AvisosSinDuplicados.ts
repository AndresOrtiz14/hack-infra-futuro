import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * EL MISMO AVISO ENTRA UNA VEZ, Y LO GARANTIZA LA BASE (auditoría 24-08, P7).
 *
 * Todos los handlers de notificaciones deduplicaban leyendo primero
 * (`existeReciente`) y escribiendo después, y el índice que existía sobre
 * (tipo, referencia_id) no era UNIQUE: dos procesos que preguntan a la vez
 * —el mismo evento por el camino rápido y por el buzón, o dos réplicas en una
 * ventana de despliegue— leen ambos "no está" y escriben los dos. La campanita
 * repetida es la razón por la que la gente deja de mirar los avisos, y entonces
 * el que sí importa (el CAF por vencer, la caja sin cerrar) pasa desapercibido.
 *
 * LA CLAVE INCLUYE EL DÍA (UTC), y no es un detalle: se leyó qué significa
 * (tipo, referencia) en cada handler real antes de elegirla.
 *  - `trial_por_vencer` → tenant, `caf_por_vencer`/`certificado_por_vencer` →
 *    caf:nivel, `stock_bajo` → ficha:occurredOn, `sistema` (RUT) → rut: en
 *    todos estos el par ya identifica UN aviso lógico y jamás se repite legítimo.
 *  - `caja_sin_cerrar` → turno, PERO con ventana de 24 h A PROPÓSITO
 *    (`on-turno-sin-cerrar.handler.ts`): un turno que sigue abierto al día
 *    siguiente SÍ debe volver a avisarse. Un único pelado sobre (tenant, tipo,
 *    referencia) habría silenciado ese segundo aviso para siempre.
 * El día acota la ventana: la redelivery real (camino rápido + buzón, con
 * minutos de diferencia) cae el mismo día y se deduplica; el re-aviso legítimo
 * del día siguiente entra. El borde de medianoche (rápido 23:59, buzón 00:01)
 * puede dejar pasar un duplicado: raro y barato, comparado con perder avisos.
 *
 * El día va como EXPRESIÓN (`timezone('UTC', occurred_on)::date`) y no como
 * columna, para no tocar la entidad ORM ni sus mappers; el INSERT condicional
 * de `crearSiNoExiste` repite la misma expresión para que Postgres infiera el
 * índice. `timezone(text, timestamptz)` es IMMUTABLE, así que puede indexarse
 * (`occurred_on::date` a secas no: depende del TimeZone de la sesión).
 *
 * Sin referencia no hay regla: los avisos creados a mano (referencia_id NULL)
 * quedan fuera del índice parcial y entran siempre.
 *
 * Los duplicados PREEXISTENTES se borran conservando el más antiguo (el que
 * habría ganado con la regla puesta). Acá sí se borra automático, a diferencia
 * del precedente de `1784550000000-CajaAtomicaIndiceUnico`: aquello eran
 * movimientos de plata; esto son copias del mismo aviso, y conservarlas es
 * exactamente el ruido que esta migración viene a apagar. El down() repone el
 * índice viejo pero no puede resucitar las copias borradas.
 */
export class AvisosSinDuplicados1785430000000 implements MigrationInterface {
  name = 'AvisosSinDuplicados1785430000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // Conserva, por grupo (tenant, tipo, referencia, día UTC), la fila más
    // antigua (empate por id, para que sea determinístico) y borra el resto.
    await queryRunner.query(`
      DELETE FROM "notificaciones_notificaciones" n
      USING "notificaciones_notificaciones" m
      WHERE n.referencia_id IS NOT NULL
        AND m.tenant_id = n.tenant_id
        AND m.tipo = n.tipo
        AND m.referencia_id = n.referencia_id
        AND timezone('UTC', m.occurred_on)::date = timezone('UTC', n.occurred_on)::date
        AND (m.occurred_on, m.id) < (n.occurred_on, n.id)
    `);
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_notificaciones_aviso_por_dia" ` +
        `ON "notificaciones_notificaciones" ` +
        `("tenant_id", "tipo", "referencia_id", (timezone('UTC', "occurred_on")::date)) ` +
        `WHERE "referencia_id" IS NOT NULL`,
    );
    // El índice viejo (tipo, referencia) queda redundante: `existeReciente`
    // consulta por (tenant, tipo, referencia), que es prefijo del índice nuevo.
    // Se elimina para no mantener dos índices que responden lo mismo.
    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_notificaciones_tipo_referencia"`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX "UQ_notificaciones_aviso_por_dia"`);
    await queryRunner.query(
      `CREATE INDEX "IDX_notificaciones_tipo_referencia" ` +
        `ON "notificaciones_notificaciones" ("tipo", "referencia_id")`,
    );
    // Las copias borradas en up() no se pueden reponer: eran duplicados del
    // mismo aviso y no había forma de distinguirlos del original.
  }
}
