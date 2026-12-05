import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, EntityManager } from 'typeorm';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { encolarEnOutbox } from '@shared/infrastructure/outbox/outbox.store';
import { CuentaCorrienteCliente } from '../../../domain/entities/cuenta-corriente-cliente.entity';
import { MovimientoCtaCte } from '../../../domain/entities/movimiento-cta-cte.entity';
import {
  CuentaCorrienteClienteRepository,
  MovimientoDeDeudor,
  ResultadoConsumoDeCupo,
  ResultadoMovimientoCtaCte,
} from '../../../domain/repositories/cuenta-corriente-cliente.repository';
import { CuentaCorrienteClienteOrmEntity } from './cuenta-corriente-cliente.orm-entity';
import { MovimientoCtaCteOrmEntity } from './movimiento-cta-cte.orm-entity';
import {
  cuentaCorrienteClienteAOrm,
  cuentaCorrienteClienteDesdeOrm,
  movimientoCtaCteAOrm,
} from './tesoreria-orm.mapper';
import { cargarMovimientos } from './movimientos-cta-cte.store';

/**
 * Cuánto vive una reserva de cupo de fiado sin que llegue el cargo de su
 * venta. En el camino normal el cargo aterriza en la misma petición (el
 * publish es sincrónico) o con el reintento del outbox a los ~30-90 segundos;
 * 10 minutos cubre eso con holgura. Una reserva huérfana (la venta que
 * reservó y nunca emitió) bloquea el cupo del cliente a lo más este rato y
 * después lo libera sola.
 */
export const RESERVA_DE_FIADO_TTL_SEG = 600;

/**
 * El cargo de una venta consume LA RESERVA DE ESA VENTA: se borra por
 * `comprobante_id`, que es exactamente la referencia del movimiento (el
 * `referenciaId` de un cargo de origen 'venta' YA es el id del comprobante).
 * Corre DENTRO de la sección crítica de la cuenta (el caller ya tiene el lock
 * de la fila), así que no compite con `consumirCupoDeFiado`.
 *
 * POR QUÉ POR IDENTIDAD Y NO POR MONTO: borrar "la más vieja de ese monto"
 * parecía inofensivo porque las reservas duran poco. Pero el cargo que llega
 * TARDE —su reserva ya venció y otra verificación la purgó— borraba la reserva
 * VIVA de otra venta del mismo monto, y en una botillería los montos repetidos
 * son la norma: esa otra venta quedaba sin respaldo, una tercera pasaba el
 * tope, y volvía la doble aprobación que la reserva vino a cerrar.
 *
 * El match por monto queda como RESPALDO y solo contra reservas sin
 * comprobante: las que ya existían cuando la columna no estaba. Si no hay
 * reserva que calce (venta sin tope, cargas de eventos viejos) no borra nada y
 * no pasa nada: la reserva es una optimización de exactitud, el tope duro lo
 * sigue dando la suma.
 */
async function consumirReservasDeFiado(
  manager: EntityManager,
  tenantId: string,
  cuentaCorrienteId: string,
  nuevos: ReadonlyArray<MovimientoCtaCte>,
): Promise<void> {
  for (const movimiento of nuevos) {
    if (movimiento.tipo.codigo !== 'cargo' || movimiento.origen.codigo !== 'venta') {
      continue;
    }
    const [, borradas]: [unknown[], number] = await manager.query(
      `DELETE FROM tesoreria_reservas_fiado
        WHERE tenant_id = $1 AND cuenta_corriente_id = $2 AND comprobante_id = $3`,
      [tenantId, cuentaCorrienteId, movimiento.referenciaId],
    );
    if (borradas > 0) {
      continue;
    }
    await manager.query(
      `DELETE FROM tesoreria_reservas_fiado
        WHERE id = (
          SELECT id FROM tesoreria_reservas_fiado
           WHERE tenant_id = $1 AND cuenta_corriente_id = $2 AND monto = $3
             AND comprobante_id IS NULL
           ORDER BY creada_en ASC
           LIMIT 1
        )`,
      [tenantId, cuentaCorrienteId, movimiento.monto.pesos],
    );
  }
}

/**
 * Adapter TypeORM de `CuentaCorrienteClienteRepository` (CuentaCorrienteCliente
 * + su kardex de movimientos). `guardar` escribe la fila de la cuenta, sus
 * movimientos y sus eventos de dominio pendientes en el outbox en una única
 * transacción (mismo patrón que `TypeOrmCobroRepository`/
 * `TypeOrmComprobanteVentaRepository`).
 */
@Injectable()
export class TypeOrmCuentaCorrienteClienteRepository implements CuentaCorrienteClienteRepository {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async guardar(cuenta: CuentaCorrienteCliente): Promise<void> {
    const tenantId = TenantContext.currentTenantId();
    await this.dataSource.transaction(async (manager) => {
      await manager.save(CuentaCorrienteClienteOrmEntity, cuentaCorrienteClienteAOrm(cuenta, tenantId));
      // Solo INSERTA: el único caller es la apertura de la cuenta (nace en
      // cero, sin movimientos), así que normalmente no hay nada que escribir.
      // Antes acá se llamaba a un "borrar todo e insertar todo" del kardex:
      // si algún día un caller nuevo pasara por acá con movimientos ya
      // persistidos, mejor que el INSERT reviente contra la clave primaria a
      // que un DELETE reescriba el historial de deuda de un cliente.
      if (cuenta.movimientos.length > 0) {
        await manager.insert(
          MovimientoCtaCteOrmEntity,
          cuenta.movimientos.map((m) => movimientoCtaCteAOrm(m, cuenta.id.toString(), tenantId)),
        );
      }
      await encolarEnOutbox(manager, tenantId, cuenta.id.toString(), cuenta.domainEvents);
    });
  }

  /**
   * La sección crítica de la cuenta corriente. Ver el contrato completo en
   * `CuentaCorrienteClienteRepository.aplicarMovimientoAtomico`.
   *
   * Solo INSERTA el movimiento nuevo: `guardar` borraba el kardex entero y lo
   * reinsertaba desde memoria, así que dos escrituras a la vez sobre el mismo
   * cliente se pisaban y una deuda desaparecía.
   */
  async aplicarMovimientoAtomico(
    clienteId: UniqueEntityId,
    referenciaId: string,
    aplicar: (cuenta: CuentaCorrienteCliente) => void,
  ): Promise<ResultadoMovimientoCtaCte> {
    const tenantId = TenantContext.currentTenantId();
    return this.dataSource.transaction(async (manager) => {
      // 1. La cuenta, con lock: cualquier otra escritura sobre este cliente
      //    espera acá en vez de leer un saldo que va a quedar viejo.
      const fila = await manager
        .createQueryBuilder(CuentaCorrienteClienteOrmEntity, 'cc')
        .setLock('pessimistic_write')
        .where('cc.tenant_id = :tenantId', { tenantId })
        .andWhere('cc.cliente_id = :clienteId', { clienteId: clienteId.toString() })
        .getOne();
      if (fila === null) {
        return { estado: 'cuenta-no-encontrada' };
      }

      // 2. La idempotencia, ya con el lock tomado: sin esto, la reentrega de un
      //    evento carga la misma venta dos veces.
      //
      //    Acotada a ESTA cuenta corriente a propósito: se preguntaba por
      //    negocio, así que dos cajeros registrando abonos a DOS clientes
      //    distintos con la misma referencia en el recibo ("transferencia del
      //    24") dejaban al segundo cliente sin su abono, con un 200 y el
      //    saldo intacto — nadie veía un error. La referencia identifica una
      //    operación DE ESTE cliente, no del negocio entero; el lock de la
      //    fila (paso 1) es lo que serializa este chequeo, y solo bloquea la
      //    cuenta de este cliente. El índice único parcial de la migración
      //    CtaCteReferenciaUnicaPorCuenta respalda la regla en la base.
      const yaAplicado = await manager.findOne(MovimientoCtaCteOrmEntity, {
        where: { tenantId, cuentaCorrienteId: fila.id, referenciaId },
      });
      if (yaAplicado !== null) {
        return { estado: 'ya-aplicado' };
      }

      // 3. El cálculo del dominio, sobre lo que se acaba de leer bajo lock.
      const movimientosPrevios = await cargarMovimientos(manager, fila.id);
      const cuenta = cuentaCorrienteClienteDesdeOrm(fila, movimientosPrevios);
      // Los ids se capturan ANTES de aplicar: el agregado se queda con el mismo
      // arreglo que recibió, así que después de `cargar`/`abonar` la lista
      // "previa" ya contiene el movimiento nuevo y compararlas no distingue
      // nada (se insertaba el saldo sin la fila que lo explica).
      const idsPrevios = new Set(movimientosPrevios.map((m) => m.id.toString()));
      aplicar(cuenta);

      // 4. Saldo, movimiento NUEVO y eventos, todo junto. Los movimientos son
      //    inmutables: los que ya estaban no se tocan.
      const nuevos = cuenta.movimientos.filter((m) => !idsPrevios.has(m.id.toString()));
      await manager.save(CuentaCorrienteClienteOrmEntity, cuentaCorrienteClienteAOrm(cuenta, tenantId));
      if (nuevos.length > 0) {
        await manager.insert(
          MovimientoCtaCteOrmEntity,
          nuevos.map((m) => movimientoCtaCteAOrm(m, cuenta.id.toString(), tenantId)),
        );
      }
      // 5. El cargo de una venta CONSUME la reserva que dejó su verificación
      //    de cupo (misma sección crítica: seguimos bajo el lock de la fila).
      //    Sin esto, la plata contaría dos veces —una como reserva y otra como
      //    deuda— y el cupo se estrangularía solo.
      await consumirReservasDeFiado(manager, tenantId, cuenta.id.toString(), nuevos);
      await encolarEnOutbox(manager, tenantId, cuenta.id.toString(), cuenta.domainEvents);
      return { estado: 'aplicado', cuenta };
    });
  }

  /**
   * Ver el contrato en `CuentaCorrienteClienteRepository.consumirCupoDeFiado`.
   *
   * La sección crítica es la MISMA fila que `aplicarMovimientoAtomico`
   * bloquea: dos verificaciones simultáneas del mismo cliente se serializan
   * acá, y la segunda ve la reserva que la primera acaba de escribir. Eso es
   * lo que la lectura sin candado de antes no podía dar: dos ventas fiadas
   * a la vez leían la misma deuda y las dos pasaban el tope juntas.
   */
  async consumirCupoDeFiado(
    clienteId: UniqueEntityId,
    monto: number,
    tope: number,
    comprobanteId: string | null = null,
  ): Promise<ResultadoConsumoDeCupo> {
    const tenantId = TenantContext.currentTenantId();
    return this.dataSource.transaction(async (manager) => {
      await manager.query(`SET LOCAL lock_timeout = '5s'`);

      // La cuenta puede no existir todavía (cliente nuevo que estrena el
      // fiado): se abre acá, igual que hace el cobro atómico. El ON CONFLICT
      // apoya en UNIQUE(tenant, cliente): dos aperturas simultáneas dejan una.
      await manager.query(
        `INSERT INTO tesoreria_cuentas_corrientes (id, tenant_id, cliente_id, saldo_deudor)
         VALUES ($1, $2, $3, 0)
         ON CONFLICT DO NOTHING`,
        [UniqueEntityId.crear().toString(), tenantId, clienteId.toString()],
      );
      const fila = await manager
        .createQueryBuilder(CuentaCorrienteClienteOrmEntity, 'cc')
        .setLock('pessimistic_write')
        .where('cc.tenant_id = :tenantId', { tenantId })
        .andWhere('cc.cliente_id = :clienteId', { clienteId: clienteId.toString() })
        .getOne();
      if (fila === null) {
        // Recién insertada o preexistente, tiene que estar. Si no está, mejor
        // reventar que fiar sin mirar el tope.
        throw new Error(`No se pudo abrir la cuenta corriente del cliente ${clienteId.toString()}`);
      }

      // ESTA VENTA YA TENÍA SU RESERVA: es el reintento de un comprobante que
      // ya pasó por acá (el doble Cobrar del mostrador, la respuesta que se
      // perdió). No se reserva de nuevo — la segunda reserva quedaría huérfana
      // estrangulando el cupo— ni se cuenta la propia como deuda ajena, que es
      // lo que hacía rebotar con "tope superado" a un reintento legítimo. Se
      // renueva el vencimiento y se contesta lo mismo que la primera vez.
      if (comprobanteId !== null) {
        const [, renovadas]: [unknown[], number] = await manager.query(
          `UPDATE tesoreria_reservas_fiado
              SET expira_en = now() + make_interval(secs => $4)
            WHERE tenant_id = $1 AND cuenta_corriente_id = $2 AND comprobante_id = $3`,
          [tenantId, fila.id, comprobanteId, RESERVA_DE_FIADO_TTL_SEG],
        );
        if (renovadas > 0) {
          return { permitido: true, deuda: Number(fila.saldoDeudor) };
        }
      }

      // Las reservas vencidas se limpian acá, bajo el mismo lock: la venta
      // que reservó y nunca emitió (folio caído, validación posterior) libera
      // el cupo sola, sin proceso de limpieza aparte.
      await manager.query(
        `DELETE FROM tesoreria_reservas_fiado
          WHERE tenant_id = $1 AND cuenta_corriente_id = $2 AND expira_en <= now()`,
        [tenantId, fila.id],
      );
      const reservas: Array<{ total: number }> = await manager.query(
        `SELECT COALESCE(SUM(monto), 0)::int AS total
           FROM tesoreria_reservas_fiado
          WHERE tenant_id = $1 AND cuenta_corriente_id = $2`,
        [tenantId, fila.id],
      );
      const deuda = Number(fila.saldoDeudor) + Number(reservas[0].total);

      if (deuda + monto > tope) {
        return { permitido: false, deuda };
      }
      // El ON CONFLICT es el árbitro de "una reserva por comprobante" cuando
      // dos requests del mismo intento llegan de verdad juntos: el segundo no
      // escribe una reserva de más. Sigue habiendo respuesta afirmativa para
      // los dos, que es lo correcto — es la misma venta preguntando dos veces.
      await manager.query(
        `INSERT INTO tesoreria_reservas_fiado
           (id, tenant_id, cuenta_corriente_id, comprobante_id, monto, creada_en, expira_en)
         VALUES (gen_random_uuid(), $1, $2, $3, $4, now(), now() + make_interval(secs => $5))
         ON CONFLICT (tenant_id, comprobante_id) WHERE comprobante_id IS NOT NULL DO NOTHING`,
        [tenantId, fila.id, comprobanteId, monto, RESERVA_DE_FIADO_TTL_SEG],
      );
      return { permitido: true, deuda };
    });
  }

  async buscarPorId(id: UniqueEntityId): Promise<CuentaCorrienteCliente | null> {
    const tenantId = TenantContext.currentTenantId();
    const fila = await this.dataSource.manager.findOne(CuentaCorrienteClienteOrmEntity, {
      where: { id: id.toString(), tenantId },
    });
    if (fila === null) {
      return null;
    }
    const movimientos = await cargarMovimientos(this.dataSource.manager, fila.id);
    return cuentaCorrienteClienteDesdeOrm(fila, movimientos);
  }

  /**
   * Solo el saldo, sin el kardex: para la lista de deudores no hacen falta los
   * movimientos y son el grueso de los datos. Ordenado por deuda descendente,
   * que es como se mira ("¿quién me debe más?").
   */
  async listarConSaldo(): Promise<{ clienteId: string; saldoDeudor: number }[]> {
    const tenantId = TenantContext.currentTenantId();
    const filas = await this.dataSource.manager
      .createQueryBuilder(CuentaCorrienteClienteOrmEntity, 'cc')
      .select(['cc.clienteId AS "clienteId"', 'cc.saldoDeudor AS "saldoDeudor"'])
      .where('cc.tenant_id = :tenantId', { tenantId })
      .andWhere('cc.saldo_deudor <> 0')
      .orderBy('cc.saldo_deudor', 'DESC')
      .getRawMany<{ clienteId: string; saldoDeudor: string | number }>();
    return filas.map((f) => ({ clienteId: f.clienteId, saldoDeudor: Number(f.saldoDeudor) }));
  }

  async movimientosDeLosDeudores(): Promise<Map<string, MovimientoDeDeudor[]>> {
    const tenantId = TenantContext.currentTenantId();
    const filas: Array<{
      cliente_id: string;
      tipo: 'cargo' | 'abono';
      monto: number;
      fecha: Date;
      referencia_id: string;
      origen: string;
      sucursal_id: string | null;
    }> =
      await this.dataSource.query(
        `SELECT cc.cliente_id, m.tipo, m.monto, m.fecha, m.referencia_id, m.origen, m.sucursal_id
           FROM tesoreria_movimientos_cta_cte m
           JOIN tesoreria_cuentas_corrientes cc ON cc.id = m.cuenta_corriente_id
          WHERE cc.tenant_id = $1 AND cc.saldo_deudor <> 0
          ORDER BY m.fecha ASC`,
        [tenantId],
      );
    const porCliente = new Map<string, MovimientoDeDeudor[]>();
    for (const f of filas) {
      const lista = porCliente.get(f.cliente_id) ?? [];
      lista.push({
        tipo: f.tipo,
        monto: Number(f.monto),
        fecha: new Date(f.fecha),
        referenciaId: f.referencia_id,
        origen: f.origen,
        sucursalId: f.sucursal_id ?? null,
      });
      porCliente.set(f.cliente_id, lista);
    }
    return porCliente;
  }

  async buscarPorClienteId(clienteId: UniqueEntityId): Promise<CuentaCorrienteCliente | null> {
    const tenantId = TenantContext.currentTenantId();
    const fila = await this.dataSource.manager.findOne(CuentaCorrienteClienteOrmEntity, {
      where: { tenantId, clienteId: clienteId.toString() },
    });
    if (fila === null) {
      return null;
    }
    const movimientos = await cargarMovimientos(this.dataSource.manager, fila.id);
    return cuentaCorrienteClienteDesdeOrm(fila, movimientos);
  }

  async buscarPorReferenciaMovimiento(referenciaId: string): Promise<CuentaCorrienteCliente | null> {
    const tenantId = TenantContext.currentTenantId();
    const movimiento = await this.dataSource.manager.findOne(MovimientoCtaCteOrmEntity, {
      where: { tenantId, referenciaId },
    });
    if (movimiento === null) {
      return null;
    }
    return this.buscarPorId(UniqueEntityId.desde(movimiento.cuentaCorrienteId));
  }
}
