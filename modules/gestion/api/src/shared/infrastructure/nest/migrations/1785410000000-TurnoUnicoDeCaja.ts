import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * UN TURNO ABIERTO POR CAJA Y POR LOCAL, GARANTIZADO POR LA BASE (P7).
 *
 * Hasta acá la regla vivía solo en el código: `AbrirCajaUseCase` preguntaba
 * "¿hay turno abierto?" y después escribía, en dos transacciones distintas y
 * sin lock. Dos aperturas simultáneas (la tablet del mostrador y el celular
 * del dueño) leían las dos que no había nada y creaban las dos el suyo: el
 * mismo día quedaba arqueado dos veces, con los mismos cobros contados en los
 * dos cierres. Y si después alguien desactivaba una de esas cajas, su turno
 * quedaba vivo y sin pantalla desde donde cerrarlo — el cuadro que ya le costó
 * once días sin poder abrir ni cerrar caja a un cliente real.
 *
 * Dos índices únicos parciales sobre `tesoreria_cierres_caja`:
 *  - por CUENTA: a lo más un cierre 'abierto' por (tenant, cuenta);
 *  - por LOCAL: a lo más un cierre 'abierto' por (tenant, sucursal). Solo
 *    cubre filas con `sucursal_id` poblada — desde este cambio la apertura
 *    exige local concreto y lo estampa siempre, así que toda fila NUEVA queda
 *    cubierta. Las filas viejas abiertas sin local siguen protegidas por la
 *    comprobación del código (`buscarAbiertoPorLocal`, que resuelve el local
 *    por la caja), que ahora corre además DENTRO de la transacción de apertura.
 *
 * El estado 'reemplazado' (reapertura, C5) no participa: solo 'abierto' es
 * exclusivo. Mismo precedente que `1784550000000-CajaAtomicaIndiceUnico`:
 * verificación previa de duplicados con mensaje accionable, y NUNCA se
 * corrigen datos desde una migración — cuál de los dos turnos es el bueno es
 * plata de un cliente y lo decide una persona.
 */
export class TurnoUnicoDeCaja1785410000000 implements MigrationInterface {
  name = 'TurnoUnicoDeCaja1785410000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // En un entorno donde la carrera ya disparó, el CREATE UNIQUE abortaría el
    // arranque con un error críptico. Mejor abortar con instrucciones.
    const porCuenta = await queryRunner.query(`
      SELECT tenant_id, cuenta_id, count(*) AS turnos, array_agg(id ORDER BY fecha) AS cierres
        FROM "tesoreria_cierres_caja"
       WHERE estado = 'abierto'
       GROUP BY 1, 2 HAVING count(*) > 1`);
    if (porCuenta.length > 0) {
      throw new Error(
        `No se puede crear UQ_tesoreria_cierre_abierto_por_cuenta: hay cuentas con MAS DE UN turno abierto. ` +
          `Hay que resolverlo a mano antes de migrar: cerrar (o marcar 'reemplazado', conservando el arqueo bueno) ` +
          `todos menos uno por cuenta, decidido con el comerciante — esta migracion NO elige por el. ` +
          `Duplicados: ${JSON.stringify(porCuenta)}`,
      );
    }
    const porLocal = await queryRunner.query(`
      SELECT tenant_id, sucursal_id, count(*) AS turnos, array_agg(id ORDER BY fecha) AS cierres
        FROM "tesoreria_cierres_caja"
       WHERE estado = 'abierto' AND sucursal_id IS NOT NULL
       GROUP BY 1, 2 HAVING count(*) > 1`);
    if (porLocal.length > 0) {
      throw new Error(
        `No se puede crear UQ_tesoreria_cierre_abierto_por_local: hay locales con MAS DE UN turno abierto. ` +
          `Hay que cerrar los sobrantes a mano antes de migrar (mismo criterio que arriba). ` +
          `Duplicados: ${JSON.stringify(porLocal)}`,
      );
    }
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_tesoreria_cierre_abierto_por_cuenta"
         ON "tesoreria_cierres_caja" ("tenant_id", "cuenta_id") WHERE estado = 'abierto'`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_tesoreria_cierre_abierto_por_local"
         ON "tesoreria_cierres_caja" ("tenant_id", "sucursal_id") WHERE estado = 'abierto' AND sucursal_id IS NOT NULL`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX IF EXISTS "UQ_tesoreria_cierre_abierto_por_local"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "UQ_tesoreria_cierre_abierto_por_cuenta"`);
  }
}
