import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { encolarEnOutbox } from '@shared/infrastructure/outbox/outbox.store';
import { Cobro } from '../../../domain/entities/cobro.entity';
import { CobroRepository } from '../../../domain/repositories/cobro.repository';
import { CobroOrmEntity } from './cobro.orm-entity';
import { cobroAOrm, cobroDesdeOrm } from './tesoreria-orm.mapper';
import {
  guardarImputaciones,
  cargarImputaciones,
  cargarImputacionesBatch,
  validarImputacionesBajoCandado,
} from './imputaciones-cobro.store';

/**
 * Señal interna de `guardarNuevoConClave`: otro request con la misma clave
 * ganó el insert. No sale de este archivo — el caller la traduce a "devolver
 * el cobro que ya estaba".
 */
class CarreraDeIdempotencia extends Error {}

/**
 * Adapter TypeORM de `CobroRepository` (Cobro + sus imputaciones). `guardar`
 * escribe la fila del cobro, sus imputaciones y sus eventos de dominio
 * pendientes en el outbox en una única transacción (mismo patrón que
 * `TypeOrmComprobanteVentaRepository` en `ventas`).
 *
 * Al guardar un cobro PAGADO además recomprueba la sobre imputación ADENTRO
 * de la transacción, bajo advisory lock por venta
 * (`validarImputacionesBajoCandado`): la validación del dominio corre sobre
 * una foto que puede envejecer mientras otro cobro imputa la misma venta.
 */
@Injectable()
export class TypeOrmCobroRepository implements CobroRepository {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async guardar(cobro: Cobro): Promise<void> {
    const tenantId = TenantContext.currentTenantId();
    await this.dataSource.transaction(async (manager) => {
      // Mismo motivo que en el resto de tesorería: un holder trabado sin
      // timeout dejaría cobros esperando el candado de la venta para siempre.
      await manager.query(`SET LOCAL lock_timeout = '5s'`);
      // Solo el cobro que se está PAGANDO imputa saldo nuevo; la anulación
      // reescribe el mismo cobro y no debe revalidar (su pendiente ya cambió).
      if (cobro.estado.esPagado()) {
        await validarImputacionesBajoCandado(manager, tenantId, cobro);
      }
      await manager.save(CobroOrmEntity, cobroAOrm(cobro, tenantId));
      await guardarImputaciones(manager, cobro.id.toString(), cobro.imputaciones);
      await encolarEnOutbox(manager, tenantId, cobro.id.toString(), cobro.domainEvents);
    });
  }

  /**
   * Mismo mecanismo que `guardarNuevoConClave` de ventas: `ON CONFLICT DO
   * NOTHING` sobre el índice único parcial y después una lectura. Preguntar
   * primero y escribir después dejaría una ventana entre el SELECT y el
   * INSERT por la que se cuelan los dos requests del mismo intento.
   *
   * El claim de la clave va PRIMERO y la validación de imputaciones después:
   * si los dos requests son el mismo intento, el perdedor tiene que recibir
   * el cobro del ganador, no un rechazo por sobre imputación contra el cobro
   * que él mismo estaba registrando.
   */
  async guardarNuevoConClave(cobro: Cobro, claveIdempotencia: string): Promise<Cobro> {
    const tenantId = TenantContext.currentTenantId();
    // Atajo para el reintento tardío (el caso común): la transacción de abajo
    // sigue siendo la garantía.
    const yaEstaba = await this.buscarPorClave(claveIdempotencia);
    if (yaEstaba !== null) {
      return yaEstaba;
    }

    try {
      await this.dataSource.transaction(async (manager) => {
        await manager.query(`SET LOCAL lock_timeout = '5s'`);
        const fila = cobroAOrm(cobro, tenantId);
        fila.claveIdempotencia = claveIdempotencia;
        const resultado = await manager
          .createQueryBuilder()
          .insert()
          .into(CobroOrmEntity)
          .values(fila)
          .orIgnore()
          .returning(['id'])
          .execute();
        // Se mira `raw`, NO `identifiers`: con `ON CONFLICT DO NOTHING`
        // TypeORM rellena `identifiers` con el id que uno le pasó aunque no
        // haya insertado nada. `raw` vacío = otro request del mismo intento
        // ganó, y no hay que escribir ni imputaciones ni eventos de este.
        const insertadas = (resultado.raw as unknown[] | undefined) ?? [];
        if (insertadas.length === 0) {
          throw new CarreraDeIdempotencia();
        }
        if (cobro.estado.esPagado()) {
          await validarImputacionesBajoCandado(manager, tenantId, cobro);
        }
        await guardarImputaciones(manager, cobro.id.toString(), cobro.imputaciones);
        await encolarEnOutbox(manager, tenantId, cobro.id.toString(), cobro.domainEvents);
      });
    } catch (error) {
      if (!(error instanceof CarreraDeIdempotencia)) {
        throw error;
      }
      const ganador = await this.buscarPorClave(claveIdempotencia);
      if (ganador === null) {
        // No debería pasar: el conflicto implica que la fila existe. Mejor
        // fallar que devolver un cobro a medio guardar.
        throw error;
      }
      return ganador;
    }
    return cobro;
  }

  async buscarPorClave(claveIdempotencia: string): Promise<Cobro | null> {
    const tenantId = TenantContext.currentTenantId();
    const fila = await this.dataSource.manager.findOne(CobroOrmEntity, {
      where: { claveIdempotencia, tenantId },
    });
    if (fila === null) {
      return null;
    }
    const imputaciones = await cargarImputaciones(this.dataSource.manager, fila.id);
    return cobroDesdeOrm(fila, imputaciones);
  }

  async buscarPorId(id: UniqueEntityId): Promise<Cobro | null> {
    const tenantId = TenantContext.currentTenantId();
    const fila = await this.dataSource.manager.findOne(CobroOrmEntity, {
      where: { id: id.toString(), tenantId },
    });
    if (fila === null) {
      return null;
    }
    const imputaciones = await cargarImputaciones(this.dataSource.manager, fila.id);
    return cobroDesdeOrm(fila, imputaciones);
  }

  async listarPorCliente(clienteId: UniqueEntityId): Promise<Cobro[]> {
    const tenantId = TenantContext.currentTenantId();
    const filas = await this.dataSource.manager.find(CobroOrmEntity, {
      where: { tenantId, clienteId: clienteId.toString() },
    });
    const imputacionesPorCobro = await cargarImputacionesBatch(this.dataSource.manager, filas.map((f) => f.id));
    return filas.map((fila) => cobroDesdeOrm(fila, imputacionesPorCobro.get(fila.id) ?? []));
  }

  async listar(): Promise<Cobro[]> {
    const tenantId = TenantContext.currentTenantId();
    const filas = await this.dataSource.manager.find(CobroOrmEntity, { where: { tenantId } });
    const imputacionesPorCobro = await cargarImputacionesBatch(this.dataSource.manager, filas.map((f) => f.id));
    return filas.map((fila) => cobroDesdeOrm(fila, imputacionesPorCobro.get(fila.id) ?? []));
  }
}
