import { EntityManager } from 'typeorm';
import { ItemRemito } from '../../../domain/entities/item-remito.entity';
import { ItemRemitoOrmEntity } from './item-remito.orm-entity';
import { itemRemitoAOrm, itemRemitoDesdeOrm } from './despacho-orm.mapper';

/**
 * Persistencia de `despacho_remitos_lineas`. Estrategia de guardado: borrar
 * todos los ítems del remito y reinsertar los actuales, dentro de la MISMA
 * transacción que la fila del remito (la pasa el caller vía `EntityManager` —
 * nunca se abre transacción propia acá). Igual que `lineas-venta.store.ts`:
 * más simple que un diff fila-por-fila y, como los ítems de un remito siempre
 * se reescriben completos desde el agregado en memoria, es equivalente en
 * resultado.
 */
export async function guardarItems(
  manager: EntityManager,
  remitoId: string,
  items: ReadonlyArray<ItemRemito>,
): Promise<void> {
  await manager.delete(ItemRemitoOrmEntity, { remitoId });
  if (items.length === 0) {
    return;
  }
  const filas = items.map((item) => itemRemitoAOrm(item, remitoId));
  await manager.insert(ItemRemitoOrmEntity, filas);
}

export async function cargarItems(manager: EntityManager, remitoId: string): Promise<ItemRemito[]> {
  const filas = await manager.find(ItemRemitoOrmEntity, { where: { remitoId } });
  return filas.map(itemRemitoDesdeOrm);
}

/** Carga ítems de varios remitos de una sola consulta (evita N+1 al listar). */
export async function cargarItemsBatch(
  manager: EntityManager,
  remitoIds: string[],
): Promise<Map<string, ItemRemito[]>> {
  const mapa = new Map<string, ItemRemito[]>();
  if (remitoIds.length === 0) {
    return mapa;
  }
  const filas = await manager
    .createQueryBuilder(ItemRemitoOrmEntity, 'i')
    .where('i.remito_id IN (:...ids)', { ids: remitoIds })
    .getMany();
  for (const fila of filas) {
    // La consulta filtra por `remito_id IN (...)`, así que acá nunca es null;
    // el `?? ''` es solo para el compilador, que no puede saberlo.
    const remitoId = fila.remitoId ?? '';
    const lista = mapa.get(remitoId) ?? [];
    lista.push(itemRemitoDesdeOrm(fila));
    mapa.set(remitoId, lista);
  }
  return mapa;
}

/**
 * Las líneas de un PEDIDO, en la misma tabla y con la misma estrategia.
 *
 * Se duplica el par guardar/cargar en vez de parametrizar la columna porque son
 * cuatro líneas y así cada llamada dice en su nombre de qué documento habla; un
 * `guardarLineas(manager, id, tipo)` obligaría a leer el tercer argumento para
 * saberlo.
 */
export async function guardarItemsDePedido(
  manager: EntityManager,
  pedidoId: string,
  items: ReadonlyArray<ItemRemito>,
): Promise<void> {
  await manager.delete(ItemRemitoOrmEntity, { pedidoId });
  if (items.length === 0) {
    return;
  }
  const filas = items.map((item) => {
    const fila = itemRemitoAOrm(item, '');
    fila.remitoId = null;
    fila.pedidoId = pedidoId;
    return fila;
  });
  await manager.insert(ItemRemitoOrmEntity, filas);
}

export async function cargarItemsDePedido(
  manager: EntityManager,
  pedidoId: string,
): Promise<ItemRemito[]> {
  const filas = await manager.find(ItemRemitoOrmEntity, { where: { pedidoId } });
  return filas.map(itemRemitoDesdeOrm);
}
