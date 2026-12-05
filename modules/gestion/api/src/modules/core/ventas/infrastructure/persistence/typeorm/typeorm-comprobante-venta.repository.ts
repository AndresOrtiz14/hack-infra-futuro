import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, EntityManager } from 'typeorm';
import { QueryDeepPartialEntity } from 'typeorm/query-builder/QueryPartialEntity';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { SucursalContext } from '@shared/infrastructure/sucursal-context';
import { encolarEnOutbox } from '@shared/infrastructure/outbox/outbox.store';
import { ComprobanteVenta } from '../../../domain/entities/comprobante-venta.entity';
import { TipoDocumentoVenta } from '../../../domain/value-objects/tipo-documento-venta.vo';
import { EstadoComprobante } from '../../../domain/value-objects/estado-comprobante.vo';
import { ComprobanteVentaRepository } from '../../../domain/repositories/comprobante-venta.repository';
import { ComprobanteNoEditableException } from '../../../ventas.exceptions';
import {
  FiltroComprobantes,
  PaginaComprobantes,
  normalizarFiltro,
} from '../../../domain/repositories/filtro-comprobantes';
import { condicionDeBusqueda, condicionDeMedioPago, condicionDeVendedor, textoDeBusqueda } from './busqueda-de-ventas';
import { ComprobanteVentaOrmEntity } from './comprobante-venta.orm-entity';
import { comprobanteVentaAOrm, comprobanteVentaDesdeOrm } from './ventas-orm.mapper';
import { guardarLineas, cargarLineas, cargarLineasBatch } from './lineas-venta.store';

/** Señal interna: otro request del mismo intento de cobro llegó primero. */
class CarreraDeIdempotencia extends Error {}

/**
 * Adapter TypeORM de `ComprobanteVentaRepository` (Track F3). `guardar` escribe
 * la fila del comprobante, sus líneas, Y sus eventos de dominio pendientes en
 * el outbox (Track F6) en una única transacción — así nunca queda un
 * comprobante sin líneas, con líneas huérfanas, o (el problema que F6 cierra)
 * emitido pero con su `comprobante.emitido` perdido para siempre si el
 * proceso cae antes de que el caso de uso alcance a llamar
 * `publisher.publish(...)`. Se lee `comprobante.domainEvents` (getter NO
 * destructivo) ANTES de que el caso de uso haga `pullDomainEvents()` — el
 * caso de uso sigue despachando por el camino rápido exactamente igual que
 * antes; el outbox es un respaldo adicional, no un reemplazo (ver
 * `docs/arquitectura.md`).
 *
 * El mismo patrón (una línea agregada a `guardar()` que escribe en el
 * outbox) ya está replicado en `TypeOrmNotaCreditoRepository`,
 * `TypeOrmNotaDebitoRepository` y los 3 repos de fiscal.
 *
 * Todas las consultas filtran por `tenant_id` del `TenantContext` activo — el
 * equivalente TypeORM del particionado que hacía `TenantScopedStore` en
 * memoria.
 */
@Injectable()
export class TypeOrmComprobanteVentaRepository implements ComprobanteVentaRepository {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  /**
   * El local de la venta: el que ya tenía si existe, o el activo si es nueva.
   *
   * Sin esto, anular una venta desde otro local se la llevaría a ese local, y
   * anularla desde el consolidado reventaría. El local de una venta se fija
   * cuando se hace y no cambia nunca más.
   */
  private async ventaYaGuardada(
    manager: EntityManager,
    tenantId: string,
    comprobanteId: string,
  ): Promise<{ sucursalId: string; usuarioId: string | null; estado: string } | null> {
    const existente = await manager.findOne(ComprobanteVentaOrmEntity, {
      where: { id: comprobanteId, tenantId },
      select: { id: true, sucursalId: true, usuarioId: true, estado: true },
    });
    return existente === null
      ? null
      : { sucursalId: existente.sucursalId, usuarioId: existente.usuarioId ?? null, estado: existente.estado };
  }

  async guardar(comprobante: ComprobanteVenta): Promise<void> {
    const tenantId = TenantContext.currentTenantId();
    await this.dataSource.transaction(async (manager) => {
      const existente = await this.ventaYaGuardada(manager, tenantId, comprobante.id.toString());
      const sucursalId = existente?.sucursalId ?? SucursalContext.paraEscribir('registrar la venta');
      const fila = comprobanteVentaAOrm(comprobante, tenantId, sucursalId);
      // QUIÉN VENDIÓ NO CAMBIA DESPUÉS DE EMITIR. El mapper anota a la persona
      // de la sesión, y eso está bien mientras la venta es un borrador (quien
      // la emite es quien la hizo). Pero volver a mandarla al SII o anularla lo
      // hace otra persona, y sin esto la venta pasaba a ser de ella: la
      // comisión y el "Atendió" se movían al que apretó el botón.
      if (existente !== null && existente.estado !== 'borrador' && existente.usuarioId !== null) {
        fila.usuarioId = existente.usuarioId;
      }
      await manager.save(ComprobanteVentaOrmEntity, fila);
      await guardarLineas(manager, comprobante.id.toString(), 'comprobante', comprobante.lineas);
      await encolarEnOutbox(manager, tenantId, comprobante.id.toString(), comprobante.domainEvents);
    });
  }

  /**
   * Guarda la venta marcada con el intento de cobro. Si la clave ya existe,
   * NO crea otra: devuelve la que ya estaba.
   *
   * `ON CONFLICT DO NOTHING` sobre el índice único y después una lectura: si
   * dos requests del mismo intento entran a la vez, una inserta y la otra
   * rebota sin error, y ambas terminan devolviendo la misma venta. Preguntar
   * primero y escribir después dejaría una ventana entre el SELECT y el INSERT
   * por la que se cuelan las dos.
   */
  async guardarNuevoConClave(
    comprobante: ComprobanteVenta,
    claveIdempotencia: string,
  ): Promise<ComprobanteVenta> {
    const tenantId = TenantContext.currentTenantId();
    const yaEstaba = await this.buscarPorClave(claveIdempotencia, tenantId);
    if (yaEstaba !== null) {
      return yaEstaba;
    }

    try {
      await this.dataSource.transaction(async (manager) => {
        const fila = comprobanteVentaAOrm(
          comprobante,
          tenantId,
          SucursalContext.paraEscribir('registrar la venta'),
        );
        fila.claveIdempotencia = claveIdempotencia;
        const resultado = await manager
          .createQueryBuilder()
          .insert()
          .into(ComprobanteVentaOrmEntity)
          // El cast es por el `receptor` jsonb: `QueryDeepPartialEntity` no
          // sabe describir un Record anidado y rechaza la entidad completa.
          .values(fila as QueryDeepPartialEntity<ComprobanteVentaOrmEntity>)
          .orIgnore()
          .returning(['id'])
          .execute();
        // Se mira `raw`, NO `identifiers`: con `ON CONFLICT DO NOTHING` TypeORM
        // rellena `identifiers` con el id que uno le pasó aunque no haya
        // insertado nada. `raw` son las filas que Postgres devolvió de verdad,
        // así que vacío significa que otro request del mismo intento ganó.
        // Se aborta para no escribir líneas ni eventos de una venta que no es.
        const insertadas = (resultado.raw as unknown[] | undefined) ?? [];
        if (insertadas.length === 0) {
          throw new CarreraDeIdempotencia();
        }
        await guardarLineas(manager, comprobante.id.toString(), 'comprobante', comprobante.lineas);
        await encolarEnOutbox(manager, tenantId, comprobante.id.toString(), comprobante.domainEvents);
      });
    } catch (error) {
      if (!(error instanceof CarreraDeIdempotencia)) {
        throw error;
      }
      const ganadora = await this.buscarPorClave(claveIdempotencia, tenantId);
      if (ganadora === null) {
        // No debería pasar: el conflicto implica que la fila existe. Si pasa,
        // es mejor fallar que devolver una venta a medio guardar.
        throw error;
      }
      return ganadora;
    }
    return comprobante;
  }

  async buscarPorClave(
    claveIdempotencia: string,
    tenantId: string = TenantContext.currentTenantId(),
  ): Promise<ComprobanteVenta | null> {
    const fila = await this.dataSource.manager.findOne(ComprobanteVentaOrmEntity, {
      where: { claveIdempotencia, tenantId },
    });
    if (fila === null) {
      return null;
    }
    const lineas = await cargarLineas(this.dataSource.manager, fila.id, 'comprobante');
    return comprobanteVentaDesdeOrm(fila, lineas);
  }

  /**
   * A propósito NO filtra por local: buscar una venta por su id tiene que
   * funcionar desde cualquiera. Es lo que permite recibir la devolución de algo
   * comprado en el otro local, o cobrar ahí una venta a crédito. Lo que sí es
   * de cada local es el LISTADO, que es de donde sale cuánto vendió cada uno.
   */
  async buscarPorId(id: UniqueEntityId): Promise<ComprobanteVenta | null> {
    const tenantId = TenantContext.currentTenantId();
    const fila = await this.dataSource.manager.findOne(ComprobanteVentaOrmEntity, {
      where: { id: id.toString(), tenantId },
    });
    if (fila === null) {
      return null;
    }
    const lineas = await cargarLineas(this.dataSource.manager, fila.id, 'comprobante');
    return comprobanteVentaDesdeOrm(fila, lineas);
  }

  /**
   * El filtro y el límite se aplican en SQL, no en memoria: traer todo y
   * recortar después no arregla nada — el costo está en la consulta y en las
   * líneas de cada venta, no en el `.slice()`.
   */
  async listar(filtro?: FiltroComprobantes): Promise<PaginaComprobantes<ComprobanteVenta>> {
    const tenantId = TenantContext.currentTenantId();
    const { desde, hasta, estados, busca, medioPago, vendedorId, clienteId, limite, offset } = normalizarFiltro(filtro);

    const qb = this.dataSource.manager
      .createQueryBuilder(ComprobanteVentaOrmEntity, 'c')
      .where('c.tenant_id = :tenantId', { tenantId });
    // Parado en un local se ven SUS ventas; en el consolidado, las de todos.
    // Es la pregunta que el dueño hace todos los días: cuánto vendió cada uno.
    const local = SucursalContext.filtro();
    if (local !== null) {
      qb.andWhere('c.sucursal_id = :local', { local });
    }
    if (desde !== undefined) {
      qb.andWhere('c.fecha >= :desde', { desde });
    }
    if (hasta !== undefined) {
      qb.andWhere('c.fecha <= :hasta', { hasta });
    }
    if (estados !== undefined && estados.length > 0) {
      qb.andWhere('c.estado IN (:...estados)', { estados });
    }
    // El buscador de la pantalla, aplicado ACÁ y no sobre las filas ya traídas:
    // el mismo criterio que usa el resumen (`condicionDeBusqueda`), para que la
    // tabla y los números de arriba miren siempre las mismas ventas.
    const textoBuscado = textoDeBusqueda(busca);
    if (textoBuscado !== null) {
      qb.andWhere(condicionDeBusqueda('c', ':busca'), { busca: textoBuscado });
    }
    if (medioPago !== undefined) {
      qb.andWhere(condicionDeMedioPago('c', ':medioPago'), { medioPago });
    }
    if (vendedorId !== undefined) {
      qb.andWhere(condicionDeVendedor('c', ':vendedorId'), { vendedorId });
    }
    if (clienteId !== undefined) {
      qb.andWhere('c.cliente_id = :clienteId', { clienteId });
    }

    // Más reciente primero: la venta que le importa al mostrador es la última,
    // y así la primera página ya trae lo que se va a mirar. `id` desempata para
    // que dos ventas del mismo segundo no bailen entre páginas.
    const total = await qb.getCount();
    const filas = await qb.orderBy('c.fecha', 'DESC').addOrderBy('c.id', 'DESC').take(limite).skip(offset).getMany();

    const lineasPorDocumento = await cargarLineasBatch(
      this.dataSource.manager,
      filas.map((f) => f.id),
      'comprobante',
    );
    return {
      items: filas.map((fila) => comprobanteVentaDesdeOrm(fila, lineasPorDocumento.get(fila.id) ?? [])),
      total,
    };
  }

  async proximoCorrelativo(tipoDocumento: TipoDocumentoVenta): Promise<number> {
    return this.proximoCorrelativoConManager(tipoDocumento, this.dataSource.manager);
  }

  private async proximoCorrelativoConManager(tipoDocumento: TipoDocumentoVenta, manager: EntityManager): Promise<number> {
    const tenantId = TenantContext.currentTenantId();
    const raw = await manager
      .createQueryBuilder(ComprobanteVentaOrmEntity, 'c')
      .select('MAX(c.correlativo)', 'maximo')
      .where('c.tenant_id = :tenantId', { tenantId })
      .andWhere('c.tipo_documento = :tipo', { tipo: tipoDocumento.codigo })
      .getRawOne<{ maximo: number | null }>();
    return (raw?.maximo ?? 0) + 1;
  }

  /**
   * Track P2: `pg_advisory_xact_lock(hashtext(tenantId+tipoDocumento))` —
   * serializa la lectura del máximo + la emisión + el guardado para el MISMO
   * tenant y tipo de documento. Dos emisiones concurrentes de boletas se
   * bloquean entre sí; una boleta y una factura concurrentes NO (secuencias
   * separadas, RN-08), igual que dos tenants distintos.
   *
   * P5 (emitir idempotente): el documento se RELEE acá adentro, ya con el
   * candado tomado. El caso de uso lo leyó ANTES de la sección crítica, así
   * que su copia puede decir 'borrador' cuando la fila ya está emitida — el
   * doble Cobrar del mostrador con el wifi caído producía exactamente eso, y
   * la segunda emisión tomaba el número siguiente y PISABA la fila: ticket
   * impreso con el N° 100 y ninguna fila 100 en la base. Con la relectura, el
   * reintento devuelve el documento como quedó, con SU correlativo, sin gastar
   * otro ni escribir nada.
   */
  async emitirConCorrelativo(
    tipoDocumento: TipoDocumentoVenta,
    documentoId: UniqueEntityId,
    emitir: (proximoCorrelativo: number) => ComprobanteVenta,
  ): Promise<ComprobanteVenta> {
    const tenantId = TenantContext.currentTenantId();
    return this.dataSource.transaction(async (manager) => {
      await manager.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`${tenantId}:${tipoDocumento.codigo}`]);

      const filaActual = await manager.findOne(ComprobanteVentaOrmEntity, {
        where: { id: documentoId.toString(), tenantId },
      });
      if (filaActual !== null && filaActual.correlativo !== null) {
        // Ya emitido por la petición que ganó la carrera (o por una anterior):
        // mismo correlativo, misma fila, sin outbox nuevo — los eventos ya
        // salieron con la emisión real.
        const lineas = await cargarLineas(manager, filaActual.id, 'comprobante');
        return comprobanteVentaDesdeOrm(filaActual, lineas);
      }
      if (filaActual !== null && !EstadoComprobante.desdeCodigo(filaActual.estado).esBorrador()) {
        // Sin correlativo pero tampoco en borrador (p. ej. un borrador anulado
        // en el medio): es la misma guarda que `asegurarBorrador()` del
        // dominio, aplicada sobre la fila FRESCA y no sobre la copia vieja.
        throw new ComprobanteNoEditableException(documentoId.toString());
      }

      const proximoNumero = await this.proximoCorrelativoConManager(tipoDocumento, manager);
      const comprobante = emitir(proximoNumero); // puede lanzar: revierte la tx entera

      const fila = comprobanteVentaAOrm(
        comprobante,
        tenantId,
        (await this.ventaYaGuardada(manager, tenantId, comprobante.id.toString()))?.sucursalId ??
          SucursalContext.paraEscribir('registrar la venta'),
      );
      await manager.save(ComprobanteVentaOrmEntity, fila);
      await guardarLineas(manager, comprobante.id.toString(), 'comprobante', comprobante.lineas);
      await encolarEnOutbox(manager, tenantId, comprobante.id.toString(), comprobante.domainEvents);
      return comprobante;
    });
  }
}
