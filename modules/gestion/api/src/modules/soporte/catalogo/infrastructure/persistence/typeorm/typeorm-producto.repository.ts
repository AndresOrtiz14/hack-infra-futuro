import { CostoActualizado, type OrigenDelCosto } from '../../../domain/events/costo-actualizado.event';
import { Money } from '@shared/domain/value-objects/money.vo';
import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, EntityManager, In } from 'typeorm';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { encolarEnOutbox } from '@shared/infrastructure/outbox/outbox.store';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { Producto } from '../../../domain/entities/producto.entity';
import {
  CuantosHayEnLaLista,
  FiltroDeLaLista,
  ProductoRepository,
  ResultadoCostoDeCompra,
  ResultadoReversionDelCosto,
} from '../../../domain/repositories/producto.repository';
import { CodigoProducto } from '../../../domain/value-objects/codigo-producto.vo';
import { ProductoOrmEntity } from './producto.orm-entity';
import { CodigoProductoOrmEntity } from './codigo-producto.orm-entity';
import { HistorialCostoOrmEntity } from './historial-costo.orm-entity';
import { PresentacionProductoOrmEntity } from './presentacion-producto.orm-entity';
import { presentacionAOrm, presentacionDesdeOrm, productoAOrm, productoDesdeOrm } from './catalogo-orm.mapper';
import type { Presentacion } from '../../../domain/presentaciones';
import { SkuDuplicadoException } from '../../../catalogo.exceptions';
import { decidirReversionDelCosto } from '../../../domain/reversion-del-costo';
import { condicionDeLasPalabras, sinTildes } from './busqueda-de-productos.sql';
import { COLUMNAS_DE_PRODUCTOS, condicionDeLosRangos, ordenPorColumna } from './columnas-de-la-lista.sql';

/** ¿Es el choque de ese índice único? (23505 de Postgres con su nombre). */
function esChoqueDeIndice(error: unknown, indice: string): boolean {
  const driver = (error as { driverError?: { code?: string; constraint?: string } } | null)?.driverError;
  return driver?.code === '23505' && driver.constraint === indice;
}

/**
 * El WHERE de la lista paginada (ver `domain/busqueda-de-productos.ts`), sobre
 * `catalogo_productos p`. Suma sus valores a `params` y los nombra por número.
 */
function condicionesDeLaLista(filtro: FiltroDeLaLista, params: unknown[]): string {
  const valor = (v: unknown) => {
    params.push(v);
    return `$${params.length}`;
  };
  const partes = [`p.activo = ${valor(filtro.estado === 'activos')}`];
  if (filtro.categoria !== null) {
    partes.push(`${sinTildes("btrim(coalesce(p.categoria, ''))")} = ${valor(filtro.categoria)}`);
  }
  partes.push(condicionDeLasPalabras(filtro.palabras, params, { conCategoria: true }));
  partes.push(condicionDeLosRangos(filtro.rangos ?? [], COLUMNAS_DE_PRODUCTOS, params));
  return partes.join(' AND ');
}

/**
 * Cómo estaba un producto cuando se leyó: sus columnas, y sus códigos y
 * presentaciones como se escriben. Es contra esto que se ve qué cambió.
 */
interface ComoSeLeyo {
  columnas: Record<string, string>;
  codigosYPresentaciones: string;
}

/** Las columnas de la fila, cada una como texto comparable (los arreglos y los jsonb también). */
function columnasComparables(fila: ProductoOrmEntity): Record<string, string> {
  return Object.fromEntries(
    Object.entries(fila)
      .filter(([columna]) => columna !== 'id' && columna !== 'tenantId')
      .map(([columna, valor]) => [columna, JSON.stringify(valor ?? null)]),
  );
}

/** Los códigos y las presentaciones como se escriben, para saber si hay que reescribirlos. */
function codigosYPresentaciones(producto: Producto): string {
  return JSON.stringify({
    codigos: producto.codigosAlternativos.map((c) => c.valor),
    presentaciones: producto.presentaciones.map((p) => ({ ...p, codigos: p.codigos.map((c) => c.valor), precio: p.precio?.pesos ?? null })),
  });
}

@Injectable()
export class TypeOrmProductoRepository implements ProductoRepository {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  /**
   * GUARDAR SOLO LO QUE CAMBIÓ (revisión del 28-11-2026, #118).
   *
   * Guardar un producto reescribía la fila entera con lo que se había leído.
   * Si dos personas lo editaban a la vez, una el precio y la otra el stock
   * mínimo, la segunda en guardar devolvía el precio al de antes; y una compra
   * que movía el costo en ese instante también se perdía. Ahora cada producto
   * leído recuerda cómo estaba, y al guardarlo se escriben solo las columnas
   * que cambiaron desde esa lectura (y los códigos y presentaciones solo si
   * cambiaron). Lo que otro cambió en las demás columnas se queda.
   *
   * No es un candado: si las dos personas cambian EL MISMO campo, gana la
   * última, como siempre. El producto nuevo, que nadie leyó, se guarda entero.
   */
  private readonly comoSeLeyo = new WeakMap<Producto, ComoSeLeyo>();

  private recordar(producto: Producto, tenantId: string): void {
    this.comoSeLeyo.set(producto, {
      columnas: columnasComparables(productoAOrm(producto, tenantId)),
      codigosYPresentaciones: codigosYPresentaciones(producto),
    });
  }

  async guardar(producto: Producto): Promise<void> {
    await this.guardarJuntos([producto]);
  }

  /**
   * Varios productos en UNA transacción, en el orden en que vienen. Es lo que
   * necesita juntar dos fichas: los códigos que pasan del viejo a la
   * presentación del nuevo se sacan primero del viejo, o el índice único de
   * los códigos rechazaría la presentación.
   */
  async guardarJuntos(productos: Producto[]): Promise<void> {
    const tenantId = TenantContext.currentTenantId();
    await this.dataSource.transaction(async (manager) => {
      for (const producto of productos) {
        await this.guardarEn(manager, tenantId, producto);
      }
    });
  }

  private async guardarEn(manager: EntityManager, tenantId: string, producto: Producto): Promise<void> {
    const productoId = producto.id.toString();
    const fila = productoAOrm(producto, tenantId);
    const antes = this.comoSeLeyo.get(producto);
    try {
      if (antes === undefined) {
        await manager.save(ProductoOrmEntity, fila);
      } else {
        const ahora = columnasComparables(fila);
        const cambiaron = Object.keys(ahora).filter((columna) => ahora[columna] !== antes.columnas[columna]);
        if (cambiaron.length > 0) {
          const columnas = fila as unknown as Record<string, unknown>;
          await manager.update(
            ProductoOrmEntity,
            { id: productoId, tenantId },
            Object.fromEntries(cambiaron.map((columna) => [columna, columnas[columna]])),
          );
        }
      }
    } catch (error) {
      // Dos personas poniendo el mismo SKU a la vez: el caso de uso preguntó
      // antes, y esta es la red para la carrera.
      if (esChoqueDeIndice(error, 'UQ_catalogo_productos_sku') && producto.sku !== null) {
        throw new SkuDuplicadoException(producto.sku);
      }
      throw error;
    }
    // Los códigos y las presentaciones se reescriben completos desde el
    // producto: son listas cortas y así no hay que llevar la cuenta de cuál se
    // agregó y cuál se sacó. Solo si cambiaron desde que se leyó: reescribirlos
    // igual borraba el código que otro le agregó mientras tanto.
    if (antes !== undefined && antes.codigosYPresentaciones === codigosYPresentaciones(producto)) {
      await encolarEnOutbox(manager, tenantId, productoId, producto.domainEvents);
      this.recordar(producto, tenantId);
      return;
    }
    await manager.delete(CodigoProductoOrmEntity, { productoId });
    await manager.delete(PresentacionProductoOrmEntity, { productoId });
    if (producto.presentaciones.length > 0) {
      await manager.insert(
        PresentacionProductoOrmEntity,
        producto.presentaciones.map((p, orden) => presentacionAOrm(p, productoId, tenantId, orden)),
      );
    }
    const codigos = [
      ...producto.codigosAlternativos.map((c) => ({ codigo: c.valor, presentacionId: null as string | null })),
      ...producto.presentaciones.flatMap((p) => p.codigos.map((c) => ({ codigo: c.valor, presentacionId: p.id }))),
    ];
    if (codigos.length > 0) {
      await manager.insert(
        CodigoProductoOrmEntity,
        codigos.map((c) => ({
          id: UniqueEntityId.crear().toString(),
          tenantId,
          productoId,
          codigo: c.codigo,
          presentacionId: c.presentacionId,
        })),
      );
    }
    await encolarEnOutbox(manager, tenantId, productoId, producto.domainEvents);
    this.recordar(producto, tenantId);
  }

  /**
   * La sección crítica del costo. Ver el contrato completo en
   * `ProductoRepository.aplicarCostoDeCompraAtomico`.
   *
   * El orden importa, igual que en stock: lock de la fila → chequeo de la
   * marca → cálculo del dominio → UPDATE selectivo + historial. El UPDATE
   * escribe SOLO `costo`: reescribir la fila entera con `save` era lo que
   * hacía que dos facturas simultáneas se pisaran el costo, y que un cambio de
   * precio hecho en ese instante se perdiera también.
   */
  async aplicarCostoDeCompraAtomico(
    productoId: UniqueEntityId,
    referenciaId: string | null,
    aplicar: (producto: Producto) => void,
    origen: OrigenDelCosto = 'compra',
  ): Promise<ResultadoCostoDeCompra> {
    const tenantId = TenantContext.currentTenantId();
    return this.dataSource.transaction(async (manager) => {
      const fila = await manager
        .createQueryBuilder(ProductoOrmEntity, 'p')
        .setLock('pessimistic_write')
        .where('p.id = :id', { id: productoId.toString() })
        .andWhere('p.tenant_id = :tenantId', { tenantId })
        .getOne();
      if (fila === null) return 'producto-no-encontrado';

      // La marca, ya con el lock tomado: el renglón del historial con esta
      // referencia se escribió en la misma transacción que el costo, así que
      // si existe, la ponderación YA corrió entera.
      if (referenciaId !== null) {
        const yaAplicado = await manager.findOne(HistorialCostoOrmEntity, {
          where: { tenantId, referenciaId },
        });
        if (yaAplicado !== null) return 'ya-aplicado';
      }

      // El cálculo del dominio sobre lo recién leído. Los códigos alternativos
      // no hacen falta: la ponderación no los mira y la fila no se reescribe.
      const producto = productoDesdeOrm(fila, []);
      aplicar(producto);
      // El evento del agregado se consume SIN publicarse: el renglón del
      // historial se escribe acá abajo, y dejar que el handler de
      // `producto.costo-actualizado` lo escribiera de nuevo lo duplicaría.
      producto.pullDomainEvents();

      const costoAnterior = fila.costo === null ? null : Number(fila.costo);
      const costoNuevo = producto.costo?.pesos ?? null;
      const hayCambio = costoNuevo !== null && costoNuevo !== costoAnterior;

      // LA MARCA SE ESCRIBE IGUAL AUNQUE EL COSTO NO SE HAYA MOVIDO.
      //
      // Antes acá había un `return 'sin-cambio'` con el argumento de que
      // "reaplicar daría lo mismo". Solo es cierto si nada cambió en el medio,
      // que es exactamente lo que una reentrega tardía NO puede garantizar
      // (revisión adversaria del 25-08). La escena: F1 trae harina al mismo
      // precio del costo vigente (mismo proveedor, misma lista) y sale por acá
      // sin marca; otra línea de F1 falla y el evento queda pendiente; en el
      // medio otra compra mueve el costo; el reintento de F1 vuelve a ponderar
      // con el saldo previo de SU movimiento y su precio viejo contra el costo
      // nuevo, y lo pisa — las unidades de F1 entran dos veces al promedio y el
      // costo retrocede.
      //
      // El renglón queda marcado `sinCambio` para que el historial que lee el
      // comerciante siga contando solo los cambios de verdad: la marca es del
      // sistema, la historia es de él.
      //
      // El único caso que NO deja marca es `costoNuevo === null`, y solo puede
      // pasar con un producto SIN costo cuya ponderación se abortó por los
      // datos de la línea (unidades ≤ 0, neto negativo): no hay costo vigente
      // que una reentrega pueda pisar, y el rechazo depende del input, no del
      // estado, así que reevaluarlo mil veces da siempre el mismo nada.
      if (!hayCambio && (referenciaId === null || costoNuevo === null)) {
        return 'sin-cambio';
      }

      if (hayCambio) {
        await manager.update(
          ProductoOrmEntity,
          { id: productoId.toString(), tenantId },
          { costo: costoNuevo },
        );
      }
      await manager.insert(HistorialCostoOrmEntity, {
        tenantId,
        productoId: productoId.toString(),
        costoAnterior,
        costoNuevo: costoNuevo,
        origen,
        fecha: new Date(),
        referenciaId,
        sinCambio: !hayCambio,
      });
      if (hayCambio) {
        await this.avisarQueCambioElCosto(manager, tenantId, productoId.toString(), costoAnterior, costoNuevo, origen);
      }
      return hayCambio ? 'aplicado' : 'sin-cambio';
    });
  }

  /** Ver `ProductoRepository.revertirCostoDeCompraAtomico`. */
  async revertirCostoDeCompraAtomico(referenciaCompra: string): Promise<ResultadoReversionDelCosto> {
    const tenantId = TenantContext.currentTenantId();
    const marca = `anulacion:${referenciaCompra}`;
    return this.dataSource.transaction(async (manager) => {
      const aporte = await manager.findOne(HistorialCostoOrmEntity, {
        where: { tenantId, referenciaId: referenciaCompra },
      });
      if (aporte === null) return { estado: 'sin-aporte' };

      const fila = await manager
        .createQueryBuilder(ProductoOrmEntity, 'p')
        .setLock('pessimistic_write')
        .where('p.id = :id', { id: aporte.productoId })
        .andWhere('p.tenant_id = :tenantId', { tenantId })
        .getOne();
      if (fila === null) return { estado: 'sin-aporte' };

      // La marca, ya con el candado tomado.
      if ((await manager.findOne(HistorialCostoOrmEntity, { where: { tenantId, referenciaId: marca } })) !== null) {
        return { estado: 'ya-revertido' };
      }

      const despues = await manager
        .createQueryBuilder(HistorialCostoOrmEntity, 'h')
        .where('h.tenant_id = :tenantId', { tenantId })
        .andWhere('h.producto_id = :productoId', { productoId: aporte.productoId })
        .andWhere('h.fecha > :fecha', { fecha: aporte.fecha })
        .andWhere('h.sin_cambio = false')
        .getCount();
      const costoActual = fila.costo === null ? null : Number(fila.costo);
      const decision = decidirReversionDelCosto({
        costoActual,
        aporte: {
          costoAnterior: aporte.costoAnterior,
          costoNuevo: aporte.costoNuevo,
          sinCambio: aporte.sinCambio,
        },
        huboCambiosDespues: despues > 0,
      });
      if (!decision.revertir) {
        return { estado: 'no-se-puede', productoId: aporte.productoId, motivo: decision.motivo };
      }

      await manager.update(ProductoOrmEntity, { id: aporte.productoId, tenantId }, { costo: decision.costo });
      await manager.insert(HistorialCostoOrmEntity, {
        tenantId,
        productoId: aporte.productoId,
        costoAnterior: costoActual,
        costoNuevo: decision.costo,
        origen: 'anulacion',
        fecha: new Date(),
        referenciaId: marca,
        sinCambio: false,
      });
      await this.avisarQueCambioElCosto(manager, tenantId, aporte.productoId, costoActual, decision.costo, 'anulacion');
      return {
        estado: 'revertido',
        productoId: aporte.productoId,
        costoAnterior: costoActual ?? 0,
        costoNuevo: decision.costo,
      };
    });
  }

  /**
   * EL COSTO CAMBIÓ, Y SE AVISA EN LA MISMA TRANSACCIÓN (29-11-2026).
   *
   * La compra, su anulación y la nota de crédito cambian el costo por acá y no
   * publicaban nada: escriben su propio renglón del historial, y el evento lo
   * habría duplicado. Pero sin el aviso, las recetas que usan ese insumo se
   * quedaban con el costo viejo: subía la harina y el pan seguía costando lo
   * mismo en Productos y en Reportes. El evento va por el buzón, con la marca
   * de que el historial ya está escrito.
   */
  private async avisarQueCambioElCosto(
    manager: EntityManager,
    tenantId: string,
    productoId: string,
    costoAnterior: number | null,
    costoNuevo: number,
    origen: OrigenDelCosto,
  ): Promise<void> {
    await encolarEnOutbox(manager, tenantId, productoId, [
      new CostoActualizado(
        productoId,
        costoAnterior === null ? null : Money.desdePesos(costoAnterior),
        Money.desdePesos(costoNuevo),
        origen,
        true,
      ),
    ]);
  }

  /**
   * Los códigos alternativos y las presentaciones de varios productos, de dos
   * consultas para todos (y no dos por producto).
   */
  private async detallesDe(
    ids: string[],
  ): Promise<{ codigos: Map<string, string[]>; presentaciones: Map<string, Presentacion[]> }> {
    const codigos = new Map<string, string[]>();
    const presentaciones = new Map<string, Presentacion[]>();
    if (ids.length === 0) return { codigos, presentaciones };
    const tenantId = TenantContext.currentTenantId();
    const filasCodigos = await this.dataSource.manager.find(CodigoProductoOrmEntity, {
      where: { tenantId, productoId: In(ids) },
    });
    const codigosDePresentacion = new Map<string, string[]>();
    for (const fila of filasCodigos) {
      const destino = fila.presentacionId ? codigosDePresentacion : codigos;
      const clave = fila.presentacionId ?? fila.productoId;
      const actuales = destino.get(clave);
      if (actuales) actuales.push(fila.codigo);
      else destino.set(clave, [fila.codigo]);
    }
    const filasPresentaciones = await this.dataSource.manager.find(PresentacionProductoOrmEntity, {
      where: { tenantId, productoId: In(ids) },
      order: { orden: 'ASC' },
    });
    for (const fila of filasPresentaciones) {
      const presentacion = presentacionDesdeOrm(fila, codigosDePresentacion.get(fila.id) ?? []);
      const actuales = presentaciones.get(fila.productoId);
      if (actuales) actuales.push(presentacion);
      else presentaciones.set(fila.productoId, [presentacion]);
    }
    return { codigos, presentaciones };
  }

  /** Arma los productos de esas filas con sus códigos y presentaciones. */
  private async armar(filas: ProductoOrmEntity[]): Promise<Producto[]> {
    const { codigos, presentaciones } = await this.detallesDe(filas.map((f) => f.id));
    const tenantId = TenantContext.currentTenantId();
    return filas.map((f) => {
      const producto = productoDesdeOrm(f, codigos.get(f.id) ?? [], presentaciones.get(f.id) ?? []);
      this.recordar(producto, tenantId);
      return producto;
    });
  }

  async buscarPorId(id: UniqueEntityId): Promise<Producto | null> {
    const tenantId = TenantContext.currentTenantId();
    const fila = await this.dataSource.manager.findOne(ProductoOrmEntity, {
      where: { id: id.toString(), tenantId },
    });
    if (fila === null) return null;
    return (await this.armar([fila]))[0];
  }

  async buscarPorCodigo(codigo: CodigoProducto): Promise<Producto | null> {
    const tenantId = TenantContext.currentTenantId();
    // Con su gemelo de 12 o 13 dígitos (ver `CodigoProducto.formas`); si los
    // dos existen en fichas distintas (cargadas antes de esto), gana el exacto.
    const exactoPrimero = <T extends { codigo: string | null }>(filas: T[]): T | undefined =>
      filas.find((f) => f.codigo === codigo.valor) ?? filas[0];
    const fila = exactoPrimero(
      await this.dataSource.manager.find(ProductoOrmEntity, {
        where: { codigo: In(codigo.formas), tenantId },
      }),
    );
    if (fila !== undefined) {
      return (await this.armar([fila]))[0];
    }
    // No es el código principal de nadie: puede ser uno de los alternativos
    // (la misma bebida con el envase viejo y el nuevo) o el de una de sus
    // presentaciones (la caja, el six-pack).
    const alternativo = exactoPrimero(
      await this.dataSource.manager.find(CodigoProductoOrmEntity, {
        where: { codigo: In(codigo.formas), tenantId },
      }),
    );
    if (alternativo === undefined) return null;
    return this.buscarPorId(UniqueEntityId.desde(alternativo.productoId));
  }

  async listarActivos(): Promise<Producto[]> {
    const tenantId = TenantContext.currentTenantId();
    const filas = await this.dataSource.manager.find(ProductoOrmEntity, {
      where: { activo: true, tenantId },
    });
    return this.armar(filas);
  }

  async listarTodos(): Promise<Producto[]> {
    const tenantId = TenantContext.currentTenantId();
    const filas = await this.dataSource.manager.find(ProductoOrmEntity, { where: { tenantId } });
    return this.armar(filas);
  }

  async contarParaLaLista(filtro: FiltroDeLaLista): Promise<CuantosHayEnLaLista> {
    const params: unknown[] = [TenantContext.currentTenantId()];
    const calzan = condicionesDeLaLista(filtro, params);
    const [fila] = await this.dataSource.query<CuantosHayEnLaLista[]>(
      `SELECT count(*) FILTER (WHERE p.activo)::int AS activos,
              count(*) FILTER (WHERE NOT p.activo)::int AS inactivos,
              count(*) FILTER (WHERE ${calzan})::int AS calzan
         FROM catalogo_productos p
        WHERE p.tenant_id = $1`,
      params,
    );
    return { activos: fila.activos, inactivos: fila.inactivos, calzan: fila.calzan };
  }

  async paginaDeLaLista(filtro: FiltroDeLaLista, desde: number, cuantos: number): Promise<Producto[]> {
    const tenantId = TenantContext.currentTenantId();
    const params: unknown[] = [tenantId];
    const calzan = condicionesDeLaLista(filtro, params);
    params.push(cuantos, desde);
    // El orden de `compararPorColumna` (ver `columnas-de-la-lista.sql`).
    const ids = (
      await this.dataSource.query<Array<{ id: string }>>(
        `SELECT p.id FROM catalogo_productos p
          WHERE p.tenant_id = $1 AND ${calzan}
          ORDER BY ${ordenPorColumna(filtro.orden, COLUMNAS_DE_PRODUCTOS)}
          LIMIT $${params.length - 1} OFFSET $${params.length}`,
        params,
      )
    ).map((f) => f.id);
    return this.enEseOrden(tenantId, ids);
  }

  async buscarPorIds(ids: UniqueEntityId[]): Promise<Producto[]> {
    return this.enEseOrden(
      TenantContext.currentTenantId(),
      ids.map((id) => id.toString()),
    );
  }

  /** Los productos del negocio con esos ids, en el orden de los ids. Los que no existen no vienen. */
  private async enEseOrden(tenantId: string, ids: string[]): Promise<Producto[]> {
    if (ids.length === 0) return [];
    const filas = await this.dataSource.manager.find(ProductoOrmEntity, { where: { tenantId, id: In(ids) } });
    const enOrden = new Map(ids.map((id, i) => [id, i]));
    filas.sort((a, b) => (enOrden.get(a.id) ?? 0) - (enOrden.get(b.id) ?? 0));
    return this.armar(filas);
  }

  async categoriasEscritas(): Promise<Array<{ texto: string; productos: number }>> {
    return this.dataSource.query<Array<{ texto: string; productos: number }>>(
      `SELECT btrim(categoria) AS texto, count(*)::int AS productos
         FROM catalogo_productos
        WHERE tenant_id = $1 AND btrim(coalesce(categoria, '')) <> ''
        GROUP BY btrim(categoria)`,
      [TenantContext.currentTenantId()],
    );
  }

  async buscarPorSku(sku: string): Promise<Producto | null> {
    const tenantId = TenantContext.currentTenantId();
    const limpio = sku.trim().toUpperCase();
    if (limpio === '') return null;
    const fila = await this.dataSource.manager.findOne(ProductoOrmEntity, { where: { tenantId, sku: limpio } });
    return fila === null ? null : (await this.armar([fila]))[0];
  }

  async existeCodigo(codigo: CodigoProducto, exceptoId?: UniqueEntityId): Promise<boolean> {
    const tenantId = TenantContext.currentTenantId();
    const qb = this.dataSource.manager
      .createQueryBuilder(ProductoOrmEntity, 'p')
      .where('p.tenant_id = :tenantId', { tenantId })
      .andWhere('p.codigo IN (:...formas)', { formas: codigo.formas });
    if (exceptoId !== undefined) {
      qb.andWhere('p.id <> :id', { id: exceptoId.toString() });
    }
    if ((await qb.getCount()) > 0) return true;

    // También choca contra los ALTERNATIVOS de otro producto: dar de alta una
    // ficha nueva con el código que otra ya reconoce parte el stock en dos, que
    // es exactamente el problema que los códigos múltiples vienen a resolver.
    const qbAlt = this.dataSource.manager
      .createQueryBuilder(CodigoProductoOrmEntity, 'c')
      .where('c.tenant_id = :tenantId', { tenantId })
      .andWhere('c.codigo IN (:...formas)', { formas: codigo.formas });
    if (exceptoId !== undefined) {
      qbAlt.andWhere('c.producto_id <> :id', { id: exceptoId.toString() });
    }
    return (await qbAlt.getCount()) > 0;
  }
}
