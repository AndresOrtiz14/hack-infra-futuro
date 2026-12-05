import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, EntityManager } from 'typeorm';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { encolarEnOutbox } from '@shared/infrastructure/outbox/outbox.store';
import { MotivoMovimiento } from '../../../domain/value-objects/motivo-movimiento.vo';
import { StockProducto } from '../../../domain/entities/stock-producto.entity';
import { EstadoTraspaso, MovimientoDelTraspaso, Traspaso } from '../../../domain/entities/traspaso.entity';
import {
  ProblemaDelMovimiento,
  ResultadoDeLaTransicion,
  TraspasoRepository,
} from '../../../domain/repositories/traspaso.repository';
import { StockInsuficienteException } from '../../../inventario.exceptions';
import { LineaTraspasoOrmEntity, TraspasoOrmEntity } from './traspaso.orm-entity';
import { aplicarMovimientoEnLocal } from './stock-en-local.store';

/** Para sacar el problema de adentro de la transacción y revertirla. */
class ProblemaEnLaTransaccion extends Error {
  constructor(readonly problema: ProblemaDelMovimiento) {
    super('movimiento del traspaso que no se pudo escribir');
  }
}

/**
 * Adapter TypeORM de `TraspasoRepository`. Ver el contrato en el puerto: lo
 * central es `transicionAtomica`, que escribe estado y stock de los dos
 * locales en una transacción, con el local de cada movimiento (nunca el del
 * request).
 */
@Injectable()
export class TypeOrmTraspasoRepository implements TraspasoRepository {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async crear(
    clave: string | null,
    armar: (numero: number) => Traspaso,
  ): Promise<{ traspaso: Traspaso; yaExistia: boolean }> {
    const tenantId = TenantContext.currentTenantId();
    return this.dataSource.transaction(async (manager) => {
      // Un candado por negocio mientras se lee el número que sigue y se
      // inserta: dos traspasos armados a la vez no sacan el mismo N°.
      await manager.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [`inventario_traspasos:${tenantId}`]);
      if (clave !== null) {
        const existente = await manager.findOne(TraspasoOrmEntity, { where: { tenantId, claveIdempotencia: clave } });
        if (existente !== null) return { traspaso: await this.rehidratar(manager, existente), yaExistia: true };
      }
      const fila: { maximo: number | null } | undefined = await manager
        .createQueryBuilder(TraspasoOrmEntity, 't')
        .select('MAX(t.numero)', 'maximo')
        .where('t.tenant_id = :tenantId', { tenantId })
        .getRawOne();
      const traspaso = armar(Number(fila?.maximo ?? 0) + 1);
      await this.escribir(manager, tenantId, traspaso, true);
      return { traspaso, yaExistia: false };
    });
  }

  async buscarPorId(id: UniqueEntityId): Promise<Traspaso | null> {
    const tenantId = TenantContext.currentTenantId();
    const fila = await this.dataSource.manager.findOne(TraspasoOrmEntity, {
      where: { id: id.toString(), tenantId },
    });
    return fila === null ? null : this.rehidratar(this.dataSource.manager, fila);
  }

  async transicionAtomica(
    id: UniqueEntityId,
    aplicar: (traspaso: Traspaso) => MovimientoDelTraspaso[] | null,
    problema: (traspaso: Traspaso, p: ProblemaDelMovimiento) => Error,
  ): Promise<ResultadoDeLaTransicion> {
    const tenantId = TenantContext.currentTenantId();
    let leido: Traspaso | null = null;
    try {
      return await this.dataSource.transaction(async (manager) => {
        // 1. El traspaso con candado: dos recepciones a la vez se ponen en fila.
        const fila = await manager
          .createQueryBuilder(TraspasoOrmEntity, 't')
          .setLock('pessimistic_write')
          .where('t.id = :id', { id: id.toString() })
          .andWhere('t.tenant_id = :tenantId', { tenantId })
          .getOne();
        if (fila === null) return { estado: 'no-encontrado' as const };
        const traspaso = await this.rehidratar(manager, fila);
        leido = traspaso;

        // 2. El agregado decide (sin I/O).
        const movimientos = aplicar(traspaso);
        if (movimientos === null) return { estado: 'ya-estaba' as const, traspaso };

        // 3. El stock, cada movimiento en SU local, con las fichas ordenadas
        //    por (local, producto). El orden es estable: la entrada y el
        //    faltante de una misma ficha quedan en ese orden.
        const ordenados = [...movimientos].sort((a, b) => {
          const ka = `${a.sucursalId}:${a.productoId}`;
          const kb = `${b.sucursalId}:${b.productoId}`;
          return ka < kb ? -1 : ka > kb ? 1 : 0;
        });
        const tocadas = new Map<string, StockProducto>();
        for (const m of ordenados) {
          const resultado = await this.escribirMovimiento(manager, tenantId, m);
          if (resultado !== null) tocadas.set(`${m.sucursalId}:${m.productoId}`, resultado);
        }

        // 4. El traspaso y sus eventos, en la misma transacción.
        await this.escribir(manager, tenantId, traspaso, false);
        return { estado: 'hecho' as const, traspaso, stocks: [...tocadas.values()] };
      });
    } catch (error) {
      if (error instanceof ProblemaEnLaTransaccion && leido !== null) throw problema(leido, error.problema);
      throw error;
    }
  }

  /** Un movimiento del traspaso en su local. Devuelve la ficha si se movió. */
  private async escribirMovimiento(
    manager: EntityManager,
    tenantId: string,
    m: MovimientoDelTraspaso,
  ): Promise<StockProducto | null> {
    const motivo = MotivoMovimiento.desdeCodigo(m.motivo);
    let resultado;
    try {
      resultado = await aplicarMovimientoEnLocal(
        manager,
        tenantId,
        m.sucursalId,
        UniqueEntityId.desde(m.productoId),
        m.referenciaId,
        (stock) =>
          m.tipo === 'entrada'
            ? stock.registrarEntrada(m.cantidad, motivo, m.referenciaId)
            : stock.registrarSalida(m.cantidad, motivo, m.referenciaId, m.permitirNegativo),
        { abrirSiNoHay: m.abrirSiNoHay },
      );
    } catch (error) {
      if (error instanceof StockInsuficienteException) {
        throw new ProblemaEnLaTransaccion({ tipo: 'sin-stock', movimiento: m, disponible: error.disponible });
      }
      throw error;
    }
    if (resultado.estado === 'stock-no-encontrado') {
      throw new ProblemaEnLaTransaccion({ tipo: 'sin-ficha', movimiento: m });
    }
    return resultado.estado === 'aplicado' ? resultado.stock : null;
  }

  private async escribir(manager: EntityManager, tenantId: string, traspaso: Traspaso, nuevo: boolean): Promise<void> {
    const id = traspaso.id.toString();
    const fila: TraspasoOrmEntity = {
      id,
      tenantId,
      numero: traspaso.numero,
      origenId: traspaso.origenId,
      destinoId: traspaso.destinoId,
      estado: traspaso.estado,
      nota: traspaso.nota,
      creadoPor: traspaso.creadoPor,
      creadoEl: traspaso.creadoEl,
      enviadoPor: traspaso.enviadoPor,
      enviadoEl: traspaso.enviadoEl,
      recibidoPor: traspaso.recibidoPor,
      recibidoEl: traspaso.recibidoEl,
      anuladoPor: traspaso.anuladoPor,
      anuladoEl: traspaso.anuladoEl,
      claveIdempotencia: traspaso.claveIdempotencia,
      guiaDteId: traspaso.guiaDteId,
    };
    if (nuevo) await manager.insert(TraspasoOrmEntity, fila);
    else await manager.save(TraspasoOrmEntity, fila);
    // Las líneas: al crear se insertan; después solo cambia lo recibido.
    for (const linea of traspaso.lineas) {
      if (nuevo) {
        await manager.insert(LineaTraspasoOrmEntity, {
          id: UniqueEntityId.crear().toString(),
          traspasoId: id,
          tenantId,
          numeroLinea: linea.numeroLinea,
          productoId: linea.productoId,
          descripcion: linea.descripcion.slice(0, 255),
          unidad: linea.unidad.slice(0, 30),
          enviada: String(linea.enviada),
          recibida: linea.recibida === null ? null : String(linea.recibida),
          costoUnitario: linea.costoUnitario,
        });
      } else {
        await manager.update(
          LineaTraspasoOrmEntity,
          { traspasoId: id, numeroLinea: linea.numeroLinea },
          { recibida: linea.recibida === null ? null : String(linea.recibida) },
        );
      }
    }
    await encolarEnOutbox(manager, tenantId, id, traspaso.domainEvents);
  }

  private async rehidratar(manager: EntityManager, fila: TraspasoOrmEntity): Promise<Traspaso> {
    const lineas = await manager.find(LineaTraspasoOrmEntity, {
      where: { traspasoId: fila.id },
      order: { numeroLinea: 'ASC' },
    });
    return Traspaso.desdePersistencia(
      {
        numero: fila.numero,
        origenId: fila.origenId,
        destinoId: fila.destinoId,
        estado: fila.estado as EstadoTraspaso,
        lineas: lineas.map((l) => ({
          numeroLinea: l.numeroLinea,
          productoId: l.productoId,
          descripcion: l.descripcion,
          unidad: l.unidad,
          enviada: Number(l.enviada),
          recibida: l.recibida === null ? null : Number(l.recibida),
          costoUnitario: l.costoUnitario,
        })),
        nota: fila.nota,
        creadoPor: fila.creadoPor,
        creadoEl: fila.creadoEl,
        enviadoPor: fila.enviadoPor,
        enviadoEl: fila.enviadoEl,
        recibidoPor: fila.recibidoPor,
        recibidoEl: fila.recibidoEl,
        anuladoPor: fila.anuladoPor,
        anuladoEl: fila.anuladoEl,
        claveIdempotencia: fila.claveIdempotencia,
        guiaDteId: fila.guiaDteId,
      },
      UniqueEntityId.desde(fila.id),
    );
  }
}
