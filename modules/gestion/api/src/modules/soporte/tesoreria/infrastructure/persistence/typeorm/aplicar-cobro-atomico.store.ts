import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, EntityManager } from 'typeorm';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { DomainEvent } from '@shared/domain/domain-event';
import { Money } from '@shared/domain/value-objects/money.vo';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { SucursalContext } from '@shared/infrastructure/sucursal-context';
import { encolarEnOutbox } from '@shared/infrastructure/outbox/outbox.store';
import { MovimientoCuenta } from '../../../domain/entities/movimiento-cuenta.entity';
import { CuentaCorrienteCliente } from '../../../domain/entities/cuenta-corriente-cliente.entity';
import { MedioPago } from '../../../domain/value-objects/medio-pago.vo';
import { OrigenMovimientoCtaCte } from '../../../domain/value-objects/origen-movimiento-cta-cte.vo';
import { CuentaOrmEntity } from './cuenta.orm-entity';
import { CuentaCorrienteClienteOrmEntity } from './cuenta-corriente-cliente.orm-entity';
import { MovimientoCtaCteOrmEntity } from './movimiento-cta-cte.orm-entity';
import {
  cuentaAOrm,
  cuentaDesdeOrm,
  cuentaCorrienteClienteAOrm,
  cuentaCorrienteClienteDesdeOrm,
  movimientoCtaCteAOrm,
} from './tesoreria-orm.mapper';
import { existeMovimientoCajaConReferencia, insertarMovimientoCaja } from './movimientos-caja.store';
import { cargarMovimientos } from './movimientos-cta-cte.store';
import {
  AplicarCobroInput,
  AplicarCobroPort,
  ResultadoAplicarCobro,
  RevertirCobroInput,
} from '../../../application/ports/aplicar-cobro.port';
import { ErrorDefinitivoDeEvento } from '@shared/infrastructure/outbox/error-definitivo-de-evento';
import {
  CuentaInactivaException,
  CuentaNoEncontradaException,
} from '../../../tesoreria.exceptions';

/**
 * Marca un error de negocio como el fallo que ningún reintento arregla (P6).
 *
 * El mismo error viaja por dos caminos con dos lectores distintos: por HTTP
 * (cobrar la libreta) el filtro muestra el mensaje de negocio y responde 4xx;
 * por el buzón, `buscarErrorDefinitivo` encuentra el `ErrorDefinitivoDeEvento`
 * en la cadena de `cause` y fracasa la fila DE INMEDIATO, con el `motivo`
 * escrito para la bandeja de fracasados. Sin esta marca, "cuenta apagada"
 * reintentaba con backoff para siempre: es la mecánica exacta del incidente
 * del 23-08 en donclaudiominimarket (15 cobros por $53.391 en "pagado" sin
 * entrar a ninguna caja, 34 reintentos, y nadie enterado).
 */
function comoFalloDefinitivo<T extends Error>(error: T, motivo: string): T {
  (error as T & { cause?: unknown }).cause = new ErrorDefinitivoDeEvento(motivo);
  return error;
}

/**
 * Aplica un cobro a la caja Y a la cuenta corriente del cliente en UNA sola
 * transacción.
 *
 * EL PROBLEMA QUE CIERRA: eran dos escrituras separadas, y la idempotencia no
 * las hacía atómicas. Escenario real: la caja se acredita, el abono a la cuenta
 * corriente lanza (el cliente no tenía cuenta abierta), el `POST /cobros`
 * responde 201 igual, y el reintento del outbox hace no-op en la caja y vuelve
 * a lanzar en la cuenta, con backoff, para siempre. Estado final permanente:
 * **la plata entró y la deuda del cliente nunca bajó**. Al cliente le siguen
 * cobrando algo que ya pagó.
 *
 * Con una transacción, o pasan las dos cosas o no pasa ninguna, y el reintento
 * del outbox arranca siempre desde un estado limpio.
 *
 * REGLA DE ORDEN DE ADQUISICIÓN (es lo que hace imposible el deadlock): se
 * toman SIEMPRE en este orden, y ninguna otra transacción de tesorería toma
 * estos dos recursos a la vez:
 *   1. fila de `tesoreria_cajas` (FOR UPDATE)
 *   2. tupla del índice único de `tesoreria_movimientos_caja`
 *   3. fila de `tesoreria_cuentas_corrientes` (FOR UPDATE)
 *   4. filas de `tesoreria_movimientos_cta_cte`
 *   5. filas de `outbox_events`
 */
@Injectable()
export class AplicarCobroAtomicoStore implements AplicarCobroPort {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async aplicar(input: AplicarCobroInput): Promise<ResultadoAplicarCobro> {
    const tenantId = TenantContext.currentTenantId();
    return this.dataSource.transaction(async (manager) => {
      // Mismo motivo que en `TypeOrmCuentaRepository`: un holder trabado sin
      // timeout congela el poller del outbox para todos los tenants.
      await manager.query(`SET LOCAL lock_timeout = '5s'`);

      // ── (1) La caja ──────────────────────────────────────────────────────
      // El local acota qué caja se puede tocar, igual que en
      // `TypeOrmCuentaRepository`: la de este local o una del negocio (banco,
      // billetera). Cobrar en la caja del otro local no es una opción.
      const localActivo = SucursalContext.filtro();
      const consultaCaja = manager
        .createQueryBuilder(CuentaOrmEntity, 'cuenta')
        .setLock('pessimistic_write')
        .where('cuenta.id = :id', { id: input.cuentaDestinoId })
        .andWhere('cuenta.tenant_id = :tenantId', { tenantId });
      if (localActivo !== null) {
        consultaCaja.andWhere('(cuenta.sucursal_id = :localActivo OR cuenta.sucursal_id IS NULL)', {
          localActivo,
        });
      }
      const filaCaja = await consultaCaja.getOne();
      // La cuenta que no existe (o no es de este local) y la cuenta apagada
      // reciben el mismo trato: fallo DEFINITIVO, no resultado ni reintento.
      // Antes "no existe" se devolvía como estado y el handler solo lo
      // logueaba, así que el buzón marcaba el evento como publicado: el cobro
      // quedaba "pagado" sin que la plata entrara a NINGUNA caja, y sin aviso.
      const medio = input.medioPago ?? 'sin medio declarado';
      if (filaCaja === null) {
        throw comoFalloDefinitivo(
          new CuentaNoEncontradaException(input.cuentaDestinoId),
          `El cobro ${input.cobroId} (medio ${medio}) apunta a la cuenta ${input.cuentaDestinoId}, ` +
            `que no existe o no es de este local: la plata no tiene dónde entrar. ` +
            `Reencolar no sirve (el cobro quedó apuntando a esa cuenta): anula el cobro ` +
            `y regístralo de nuevo. Revisa además el destino del medio para los que vienen.`,
        );
      }
      if (!filaCaja.activa) {
        throw comoFalloDefinitivo(
          new CuentaInactivaException(filaCaja.nombre),
          `El cobro ${input.cobroId} (medio ${medio}) apunta a la cuenta «${filaCaja.nombre}», ` +
            `que está desactivada: la plata no puede entrar y reintentar no lo arregla. ` +
            `Reactiva esa cuenta y reencola este evento (cambiar el destino del medio solo ` +
            `vale para los cobros nuevos: este ya quedó apuntando a «${filaCaja.nombre}»).`,
        );
      }

      const referenciaCaja = `cobro:${input.cobroId}`;
      // La idempotencia se mira sobre la CAJA: si el cobro ya entró, ya se
      // aplicó entero (las dos mitades viajan juntas desde este cambio).
      if (await existeMovimientoCajaConReferencia(manager, tenantId, referenciaCaja)) {
        return { estado: 'ya-aplicado' };
      }

      const caja = cuentaDesdeOrm(filaCaja);
      const monto = Money.desdePesos(input.monto);
      caja.aplicarMovimiento(monto, input.concepto);
      const movimientoCaja = MovimientoCuenta.crear({
        cuentaId: caja.id,
        delta: monto,
        concepto: input.concepto.trim(),
        saldoResultante: caja.saldo,
        referenciaId: referenciaCaja,
        // Sin medio declarado (pago de libreta con cuenta elegida a mano), el
        // arqueo trata el movimiento como efectivo histórico (RN-23).
        medioPago: input.medioPago != null ? MedioPago.desdeCodigo(input.medioPago) : null,
        // A la hora en que entró la plata (la `fecha_pago` del cobro), que es
        // con la que el arqueo ubica el cobro en su turno.
        fecha: input.fecha,
      });
      // Cubre la carrera que el lock no puede: la misma referencia sobre
      // cuentas distintas.
      if (!(await insertarMovimientoCaja(manager, tenantId, movimientoCaja))) {
        return { estado: 'ya-aplicado' };
      }
      await manager.save(CuentaOrmEntity, cuentaAOrm(caja, tenantId, filaCaja.sucursalId));

      // ── (2) La cuenta corriente del cliente ──────────────────────────────
      const cuentaCorriente = await this.cuentaCorrienteConLock(manager, tenantId, input.clienteId);
      cuentaCorriente.cuenta.abonar(
        monto,
        OrigenMovimientoCtaCte.desdeCodigo(input.origen ?? 'cobro'),
        input.cobroId,
      );
      const nuevos = cuentaCorriente.cuenta.movimientos.filter(
        (m) => !cuentaCorriente.idsPrevios.has(m.id.toString()),
      );
      await manager.save(
        CuentaCorrienteClienteOrmEntity,
        cuentaCorrienteClienteAOrm(cuentaCorriente.cuenta, tenantId),
      );
      if (nuevos.length > 0) {
        await manager.insert(
          MovimientoCtaCteOrmEntity,
          nuevos.map((m) => movimientoCtaCteAOrm(m, cuentaCorriente.cuenta.id.toString(), tenantId)),
        );
      }

      // ── (3) Los eventos de ambos agregados ───────────────────────────────
      await encolarEnOutbox(manager, tenantId, caja.id.toString(), caja.domainEvents);
      await encolarEnOutbox(
        manager,
        tenantId,
        cuentaCorriente.cuenta.id.toString(),
        cuentaCorriente.cuenta.domainEvents,
      );
      return { estado: 'aplicado' };
    });
  }

  /**
   * EL ESPEJO DE LA IDA: la anulación de un cobro, en UNA transacción.
   *
   * EL PROBLEMA QUE CIERRA: `OnCobroAnuladoHandler` hacía dos llamadas —
   * primero le sacaba la plata a la caja, después volvía a cargar la deuda del
   * cliente— en dos transacciones separadas. Un despliegue en el medio, o un
   * cliente sin cuenta corriente abierta (el segundo paso lanzaba), dejaba la
   * caja más pobre y al deudor desaparecido: un faltante en el arqueo y una
   * deuda que nadie volvería a cobrar, sin nada en pantalla que explicara
   * ninguna de las dos cosas. El propio comentario del handler confesaba que
   * las dos escrituras no compartían transacción.
   *
   * Mismo orden de adquisición que `aplicar` (caja → kardex de caja → cuenta
   * corriente → kardex de cta cte → outbox), así el deadlock sigue siendo
   * imposible. La referencia es la HISTÓRICA del handler
   * (`{cobroId}:anulacion`, distinta del abono original a propósito), y cada
   * mitad se verifica por separado: una anulación que quedó a medias ANTES de
   * este cambio se completa en la reentrega, en vez de hacer no-op y dar el
   * estado torcido por bueno.
   */
  async revertir(input: RevertirCobroInput): Promise<ResultadoAplicarCobro> {
    const tenantId = TenantContext.currentTenantId();
    return this.dataSource.transaction(async (manager) => {
      await manager.query(`SET LOCAL lock_timeout = '5s'`);

      // ── (1) La caja, con el mismo trato del destino inutilizable ─────────
      const localActivo = SucursalContext.filtro();
      const consultaCaja = manager
        .createQueryBuilder(CuentaOrmEntity, 'cuenta')
        .setLock('pessimistic_write')
        .where('cuenta.id = :id', { id: input.cuentaDestinoId })
        .andWhere('cuenta.tenant_id = :tenantId', { tenantId });
      if (localActivo !== null) {
        consultaCaja.andWhere('(cuenta.sucursal_id = :localActivo OR cuenta.sucursal_id IS NULL)', {
          localActivo,
        });
      }
      const filaCaja = await consultaCaja.getOne();
      if (filaCaja === null) {
        throw comoFalloDefinitivo(
          new CuentaNoEncontradaException(input.cuentaDestinoId),
          `La anulación del cobro ${input.cobroId} apunta a la cuenta ${input.cuentaDestinoId}, ` +
            `que no existe o no es de este local: no hay de dónde devolver la plata. ` +
            `Revisa las cuentas del negocio y reencola este evento.`,
        );
      }
      if (!filaCaja.activa) {
        throw comoFalloDefinitivo(
          new CuentaInactivaException(filaCaja.nombre),
          `La anulación del cobro ${input.cobroId} apunta a la cuenta «${filaCaja.nombre}», ` +
            `que está desactivada: la reversa no puede salir de ahí y reintentar no lo arregla. ` +
            `Reactiva esa cuenta y reencola este evento.`,
        );
      }

      // ── (2) ¿LA IDA LLEGÓ A APLICARSE? ───────────────────────────────────
      //
      // No se devuelve plata que nunca entró. `revertir` verificaba sus dos
      // mitades pero nunca la del camino de IDA, y desde que "cuenta apagada"
      // es un fracaso definitivo hay un estado nuevo y perfectamente posible:
      // el cobro quedó 'pagado' con su `cobro.registrado` fracasado, la plata
      // no entró a ninguna caja. Anular ESE cobro —que es justo lo que el
      // dueño hace para "limpiar", los 15 cobros por $53.391 del 23-08 están
      // esperando eso— debitaba la caja por plata que jamás entró Y volvía a
      // cargar la deuda: el cliente terminaba debiendo el DOBLE y la caja
      // quedaba corta, en silencio y para siempre.
      //
      // El error es TRANSITORIO a propósito (sin `ErrorDefinitivoDeEvento`):
      // el buzón reintenta con backoff, así que si la ida solo venía atrasada
      // —falló por lock_timeout y el cajero anuló de inmediato— la reentrega
      // aterriza después de la ida y la reversa procede. Y si la ida nunca va
      // a llegar, la anulación agota intentos y cae a la bandeja de fracasados
      // JUNTO a su ida, que es la verdad del asunto y lo que hay que mirar.
      //
      // El legado pasa este control sin ruido: una anulación a medias ANTERIOR
      // a este cambio tiene su ida aplicada (por eso quedó a medias).
      const referenciaIda = `cobro:${input.cobroId}`;
      if (!(await existeMovimientoCajaConReferencia(manager, tenantId, referenciaIda))) {
        throw new Error(
          `La anulación del cobro ${input.cobroId} llegó antes que el cobro mismo: no hay movimiento ` +
            `«${referenciaIda}» en ninguna caja, así que no hay plata que devolver. Si el cobro quedó ` +
            `'pagado' con su evento fracasado, arregla PRIMERO la ida (reactiva la cuenta destino y ` +
            `reencólala); esta reversa se reintenta sola y, si no, cae a fracasados junto a ella.`,
        );
      }

      const referenciaReversion = `${input.cobroId}:anulacion`;
      const eventosPendientes: Array<{ aggregateId: string; eventos: ReadonlyArray<DomainEvent> }> = [];

      const cajaYaDebitada = await existeMovimientoCajaConReferencia(
        manager,
        tenantId,
        referenciaReversion,
      );
      if (!cajaYaDebitada) {
        const caja = cuentaDesdeOrm(filaCaja);
        const delta = Money.desdePesos(-input.monto);
        caja.aplicarMovimiento(delta, input.concepto);
        const movimientoCaja = MovimientoCuenta.crear({
          cuentaId: caja.id,
          delta,
          concepto: input.concepto.trim(),
          saldoResultante: caja.saldo,
          referenciaId: referenciaReversion,
          // El evento de anulación no viaja con el medio; sin medio, el arqueo
          // lo cuenta como efectivo histórico (RN-23) — igual que el handler
          // que este método reemplaza.
          medioPago: null,
        });
        if (!(await insertarMovimientoCaja(manager, tenantId, movimientoCaja))) {
          // Bajo el lock de la caja nadie más puede reclamar esta referencia;
          // si igual pasó, la reversa ya está y no hay nada que escribir.
          return { estado: 'ya-aplicado' };
        }
        await manager.save(CuentaOrmEntity, cuentaAOrm(caja, tenantId, filaCaja.sucursalId));
        eventosPendientes.push({ aggregateId: caja.id.toString(), eventos: caja.domainEvents });
      }

      // ── (3) La cuenta corriente: la deuda VUELVE ─────────────────────────
      const cuentaCorriente = await this.cuentaCorrienteConLock(manager, tenantId, input.clienteId);
      const deudaYaVolvio = cuentaCorriente.cuenta.yaAplico(referenciaReversion);
      if (cajaYaDebitada && deudaYaVolvio) {
        return { estado: 'ya-aplicado' };
      }
      if (!deudaYaVolvio) {
        cuentaCorriente.cuenta.cargar(
          Money.desdePesos(input.monto),
          OrigenMovimientoCtaCte.desdeCodigo('anulacion'),
          referenciaReversion,
        );
        const nuevos = cuentaCorriente.cuenta.movimientos.filter(
          (m) => !cuentaCorriente.idsPrevios.has(m.id.toString()),
        );
        await manager.save(
          CuentaCorrienteClienteOrmEntity,
          cuentaCorrienteClienteAOrm(cuentaCorriente.cuenta, tenantId),
        );
        if (nuevos.length > 0) {
          await manager.insert(
            MovimientoCtaCteOrmEntity,
            nuevos.map((m) =>
              movimientoCtaCteAOrm(m, cuentaCorriente.cuenta.id.toString(), tenantId),
            ),
          );
        }
        eventosPendientes.push({
          aggregateId: cuentaCorriente.cuenta.id.toString(),
          eventos: cuentaCorriente.cuenta.domainEvents,
        });
      }

      // ── (4) Los eventos, al final: el orden de adquisición deja el outbox
      // último, igual que en `aplicar` ──────────────────────────────────────
      for (const pendiente of eventosPendientes) {
        await encolarEnOutbox(manager, tenantId, pendiente.aggregateId, pendiente.eventos);
      }
      return { estado: 'aplicado' };
    });
  }

  /**
   * La cuenta corriente del cliente, con lock. Si no existe se ABRE acá mismo,
   * dentro de la transacción.
   *
   * Se abre sola al crear el cliente (`OnClienteCreadoHandler`), así que que
   * falte significa que ese evento se perdió. Abrirla es reparar eso, no
   * inventar nada: la alternativa era fallar el cobro para siempre, que es
   * justo el estado permanente que este store existe para evitar.
   */
  private async cuentaCorrienteConLock(
    manager: EntityManager,
    tenantId: string,
    clienteId: string,
  ): Promise<{ cuenta: CuentaCorrienteCliente; idsPrevios: Set<string> }> {
    const fila = await manager
      .createQueryBuilder(CuentaCorrienteClienteOrmEntity, 'cc')
      .setLock('pessimistic_write')
      .where('cc.tenant_id = :tenantId', { tenantId })
      .andWhere('cc.cliente_id = :clienteId', { clienteId })
      .getOne();

    if (fila === null) {
      const nueva = CuentaCorrienteCliente.crear({ clienteId: UniqueEntityId.desde(clienteId) });
      await manager.save(CuentaCorrienteClienteOrmEntity, cuentaCorrienteClienteAOrm(nueva, tenantId));
      return { cuenta: nueva, idsPrevios: new Set<string>() };
    }

    const movimientosPrevios = await cargarMovimientos(manager, fila.id);
    // Los ids se capturan ANTES de mutar: el agregado se queda con el mismo
    // arreglo, así que después de `abonar` la lista "previa" ya contiene el
    // movimiento nuevo y compararlas no distinguiría nada.
    return {
      cuenta: cuentaCorrienteClienteDesdeOrm(fila, movimientosPrevios),
      idsPrevios: new Set(movimientosPrevios.map((m) => m.id.toString())),
    };
  }
}
