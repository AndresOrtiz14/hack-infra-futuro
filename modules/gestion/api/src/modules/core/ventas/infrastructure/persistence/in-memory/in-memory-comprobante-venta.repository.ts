import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { InMemoryRepository } from '@shared/infrastructure/in-memory-repository';
import { ComprobanteVenta } from '../../../domain/entities/comprobante-venta.entity';
import { TipoDocumentoVenta } from '../../../domain/value-objects/tipo-documento-venta.vo';
import { ComprobanteVentaRepository } from '../../../domain/repositories/comprobante-venta.repository';
import {
  FiltroComprobantes,
  PaginaComprobantes,
  normalizarFiltro,
} from '../../../domain/repositories/filtro-comprobantes';

/**
 * Implementación en memoria de `ComprobanteVentaRepository`. `proximoNumero` lleva un
 * correlativo interno SEPARADO por tipo de documento (boletas y facturas no
 * comparten numeración, RN-08); el adaptador real debe hacerlo atómico.
 */
export class InMemoryComprobanteVentaRepository extends InMemoryRepository<ComprobanteVenta> implements ComprobanteVentaRepository {
  /** Mismo contrato que el adapter real, filtro y tope incluidos: si acá no se acota, los tests no ven el corte. */
  async listar(filtro?: FiltroComprobantes): Promise<PaginaComprobantes<ComprobanteVenta>> {
    const { desde, hasta, estados, clienteId, limite, offset } = normalizarFiltro(filtro);
    const coinciden = this.todos()
      .filter((c) => clienteId === undefined || c.clienteId.toString() === clienteId)
      .filter((c) => desde === undefined || c.fecha.getTime() >= desde.getTime())
      .filter((c) => hasta === undefined || c.fecha.getTime() <= hasta.getTime())
      .filter((c) => estados === undefined || estados.length === 0 || estados.includes(c.estado.codigo))
      .sort((a, b) => b.fecha.getTime() - a.fecha.getTime() || b.id.toString().localeCompare(a.id.toString()));
    return { items: coinciden.slice(offset, offset + limite), total: coinciden.length };
  }

  /**
   * Mismo contrato que el adapter real: la segunda llamada con la misma clave
   * devuelve la venta de la primera, no una nueva.
   */
  async guardarNuevoConClave(
    comprobante: ComprobanteVenta,
    claveIdempotencia: string,
  ): Promise<ComprobanteVenta> {
    const yaEstaba = this.porClave.get(claveIdempotencia);
    if (yaEstaba !== undefined) {
      const existente = await this.buscarPorId(yaEstaba);
      if (existente !== null) {
        return existente;
      }
    }
    await this.guardar(comprobante);
    this.porClave.set(claveIdempotencia, comprobante.id);
    return comprobante;
  }

  async buscarPorClave(claveIdempotencia: string): Promise<ComprobanteVenta | null> {
    const id = this.porClave.get(claveIdempotencia);
    return id === undefined ? null : this.buscarPorId(id);
  }

  /** Clave del intento de cobro → venta que quedó. Vive fuera del agregado, igual que la columna. */
  private readonly porClave = new Map<string, UniqueEntityId>();

  async proximoCorrelativo(tipoDocumento: TipoDocumentoVenta): Promise<number> {
    const maximo = this.todos()
      .filter((c) => c.tipoDocumento.codigo === tipoDocumento.codigo && c.correlativo != null)
      .reduce((max, c) => (c.correlativo! > max ? c.correlativo! : max), 0);
    return maximo + 1;
  }

  /**
   * En memoria no hay concurrencia real que romper — mismo contrato que el
   * adapter TypeORM (Track P2), incluida la relectura de P5: si el documento
   * guardado ya tiene correlativo, se devuelve como está, sin tomar otro.
   */
  async emitirConCorrelativo(
    tipoDocumento: TipoDocumentoVenta,
    documentoId: UniqueEntityId,
    emitir: (proximoCorrelativo: number) => ComprobanteVenta,
  ): Promise<ComprobanteVenta> {
    const guardado = await this.buscarPorId(documentoId);
    if (guardado !== null && guardado.correlativo !== null) {
      return guardado;
    }
    const proximoCorrelativo = await this.proximoCorrelativo(tipoDocumento);
    const comprobante = emitir(proximoCorrelativo);
    await this.guardar(comprobante);
    return comprobante;
  }
}
