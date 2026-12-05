import { EntityManager } from 'typeorm';
import { LineaVenta } from '../../../domain/entities/linea-venta.entity';
import { LineaVentaOrmEntity } from './linea-venta.orm-entity';
import { lineaVentaAOrm, lineaVentaDesdeOrm } from './ventas-orm.mapper';

type DocumentoTipo = LineaVentaOrmEntity['documentoTipo'];

/**
 * Persistencia de `lineas_venta`, compartida por los 3 repos TypeORM
 * (comprobante/NC/ND): la tabla es una sola (ver `linea-venta.orm-entity.ts`),
 * así que el CRUD de líneas se escribe una vez acá en vez de tres veces.
 *
 * Estrategia de guardado: borrar todas las líneas del documento y reinsertar
 * las actuales, dentro de la MISMA transacción que la fila del documento (la
 * pasa el caller vía `EntityManager` — nunca se abre transacción propia acá).
 * Es más simple que un diff fila-por-fila y, como las líneas de un documento
 * siempre se reescriben completas desde el agregado en memoria, es
 * equivalente en resultado y mucho menos propenso a bugs de sincronización.
 */
export async function guardarLineas(
  manager: EntityManager,
  documentoId: string,
  documentoTipo: DocumentoTipo,
  lineas: ReadonlyArray<LineaVenta>,
): Promise<void> {
  await manager.delete(LineaVentaOrmEntity, { documentoId, documentoTipo });
  if (lineas.length === 0) {
    return;
  }
  const filas = lineas.map((l) => lineaVentaAOrm(l, documentoId, documentoTipo));
  await manager.insert(LineaVentaOrmEntity, filas);
}

export async function cargarLineas(
  manager: EntityManager,
  documentoId: string,
  documentoTipo: DocumentoTipo,
): Promise<LineaVenta[]> {
  const filas = await manager.find(LineaVentaOrmEntity, { where: { documentoId, documentoTipo } });
  return filas.map(lineaVentaDesdeOrm);
}

/** Carga líneas de varios documentos de una sola consulta (evita N+1 al listar). */
export async function cargarLineasBatch(
  manager: EntityManager,
  documentoIds: string[],
  documentoTipo: DocumentoTipo,
): Promise<Map<string, LineaVenta[]>> {
  const mapa = new Map<string, LineaVenta[]>();
  if (documentoIds.length === 0) {
    return mapa;
  }
  const filas = await manager
    .createQueryBuilder(LineaVentaOrmEntity, 'l')
    .where('l.documento_id IN (:...ids)', { ids: documentoIds })
    .andWhere('l.documento_tipo = :tipo', { tipo: documentoTipo })
    .getMany();
  for (const fila of filas) {
    const lista = mapa.get(fila.documentoId) ?? [];
    lista.push(lineaVentaDesdeOrm(fila));
    mapa.set(fila.documentoId, lista);
  }
  return mapa;
}
