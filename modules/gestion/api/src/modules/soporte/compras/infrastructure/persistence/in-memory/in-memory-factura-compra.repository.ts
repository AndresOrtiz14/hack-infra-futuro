import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { InMemoryRepository } from '@shared/infrastructure/in-memory-repository';
import { FacturaCompra } from '../../../domain/entities/factura-compra.entity';
import { FacturaCompraRepository } from '../../../domain/repositories/factura-compra.repository';
import { CodigoTipoDocumentoCompra } from '../../../domain/value-objects/tipo-documento-compra.vo';

/**
 * Implementación en memoria de `FacturaCompraRepository`. Persiste la factura
 * con sus renglones (el agregado completo) por id; `guardar` es un upsert
 * heredado de la base tenant-aware.
 */
export class InMemoryFacturaCompraRepository
  extends InMemoryRepository<FacturaCompra>
  implements FacturaCompraRepository
{
  /** En memoria no hay carreras: leer, cambiar y guardar. */
  async modificarConCandado<R>(
    id: UniqueEntityId,
    cambiar: (factura: FacturaCompra) => R,
  ): Promise<{ factura: FacturaCompra; resultado: R } | null> {
    const factura = await this.buscarPorId(id);
    if (factura === null) return null;
    const resultado = cambiar(factura);
    await this.guardar(factura);
    return { factura, resultado };
  }

  async guardarNotaYRebajar<R>(
    nota: FacturaCompra,
    facturaId: UniqueEntityId,
    rebajar: (factura: FacturaCompra) => R,
  ): Promise<{ factura: FacturaCompra; resultado: R } | null> {
    const factura = await this.buscarPorId(facturaId);
    if (factura === null) return null;
    const resultado = rebajar(factura);
    await this.guardar(nota);
    await this.guardar(factura);
    return { factura, resultado };
  }

  async listarPorProveedor(proveedorId: UniqueEntityId): Promise<FacturaCompra[]> {
    return this.todos().filter((f) => f.proveedorId.equals(proveedorId));
  }

  async listarPendientes(): Promise<FacturaCompra[]> {
    return this.todos().filter((f) => f.estado.esPendiente());
  }

  existeVigenteConNumero(
    proveedorId: UniqueEntityId,
    tipoDocumento: CodigoTipoDocumentoCompra,
    numeroDocumento: string,
  ): Promise<boolean> {
    return Promise.resolve(
      this.todos().some(
        (f) =>
          f.proveedorId.equals(proveedorId) &&
          f.tipoDocumento.codigo === tipoDocumento &&
          f.numeroDocumento === numeroDocumento &&
          f.estado.codigo !== 'anulada',
      ),
    );
  }
}
