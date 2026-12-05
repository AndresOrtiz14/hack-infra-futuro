import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { FacturaCompra } from '../entities/factura-compra.entity';
import { CodigoTipoDocumentoCompra } from '../value-objects/tipo-documento-compra.vo';

/**
 * Puerto de persistencia del agregado FacturaCompra. La implementación
 * (infrastructure) persiste la factura junto con sus renglones (ArticuloCompra,
 * entidad hija) en la misma transacción del agregado. `listarPendientes`
 * alimenta la vista de cuentas por pagar; `listarPorProveedor`, el historial.
 */
export abstract class FacturaCompraRepository {
  abstract guardar(factura: FacturaCompra): Promise<void>;
  abstract buscarPorId(id: UniqueEntityId): Promise<FacturaCompra | null>;
  /**
   * Lee la factura CON SU FILA TOMADA, la cambia con `cambiar` y la guarda con
   * sus eventos, todo en una transacción: dos abonos a la vez se ponen en fila
   * en vez de pisarse. `null` si no existe en este negocio. `cambiar` no hace
   * I/O: decide sobre el agregado y devuelve lo que el caso de uso necesita.
   */
  abstract modificarConCandado<R>(
    id: UniqueEntityId,
    cambiar: (factura: FacturaCompra) => R,
  ): Promise<{ factura: FacturaCompra; resultado: R } | null>;
  /**
   * Guarda la nota de crédito nueva y rebaja la factura que corrige (tomada con
   * candado) en UNA transacción. `null` si la factura no existe.
   */
  abstract guardarNotaYRebajar<R>(
    nota: FacturaCompra,
    facturaId: UniqueEntityId,
    rebajar: (factura: FacturaCompra) => R,
  ): Promise<{ factura: FacturaCompra; resultado: R } | null>;
  abstract listarPorProveedor(proveedorId: UniqueEntityId): Promise<FacturaCompra[]>;
  /** Facturas aún por pagar (estado pendiente) del tenant. */
  abstract listarPendientes(): Promise<FacturaCompra[]>;
  /**
   * RN-02: ¿hay otra compra de ese proveedor, con ese papel y ese número, que
   * siga valiendo (pendiente o pagada)? Las anuladas no cuentan: su número
   * queda libre para volver a cargar el mismo papel bien.
   *
   * El tipo de papel cuenta porque cada uno lleva su propia numeración: la
   * boleta 100 y la factura 100 del mismo proveedor son dos papeles.
   *
   * Devuelve un sí o un no, y no la factura, a propósito: armar el agregado
   * entero para preguntar si existe es trabajo de más en cada carga, y si una
   * factura vieja quedó con un dato que el dominio ya no sabe leer, la carga
   * NUEVA reventaba por culpa de la vieja.
   */
  abstract existeVigenteConNumero(
    proveedorId: UniqueEntityId,
    tipoDocumento: CodigoTipoDocumentoCompra,
    numeroDocumento: string,
  ): Promise<boolean>;
}
