import { AgregarLineaVentaUseCase } from './agregar-linea-venta.use-case';
import { EnvaseDeProductoPort } from '../ports/envase-de-producto.port';
import { ProductoSinEnvaseException } from '../../ventas.exceptions';

export interface AgregarConEnvaseInput {
  documentoId: string;
  productoId: string;
  cantidad: number;
  /**
   * Cuántos cascos vacíos trajo el cliente. Se le cobra envase solo por los que
   * NO trajo.
   */
  envasesDevueltos: number;
}

/**
 * Vende un producto con envase retornable, cobrando la garantía de los envases
 * que el cliente no devolvió.
 *
 * DOS LÍNEAS Y NO UNA, a propósito: el cliente tiene que ver cuánto pagó de
 * producto y cuánto de envase, porque el envase es lo que le van a devolver
 * cuando traiga el casco. Sumarlo al precio de la bebida haría imposible
 * explicarle qué le corresponde de vuelta.
 *
 * Si trajo tantos cascos como botellas lleva, no se cobra envase y no se agrega
 * la segunda línea: una línea en $0 en el documento es ruido.
 *
 * Traer MÁS cascos de los que lleva es otra cosa —el cliente quiere su plata de
 * vuelta— y eso es un egreso de caja, no una venta: se registra como movimiento
 * en Caja con su concepto.
 */
export class AgregarConEnvaseUseCase {
  constructor(
    private readonly agregarItem: AgregarLineaVentaUseCase,
    private readonly envases: EnvaseDeProductoPort,
  ) {}

  async execute(input: AgregarConEnvaseInput): Promise<void> {
    const envase = await this.envases.consultar(input.productoId);
    if (envase === null) {
      throw new ProductoSinEnvaseException(input.productoId);
    }

    await this.agregarItem.execute({
      documentoId: input.documentoId,
      linea: {
        productoId: input.productoId,
        descripcion: envase.nombre,
        cantidad: input.cantidad,
        precioUnitarioBruto: envase.precioProducto,
        tasaIva: envase.tasaIva,
      },
    });

    // Nunca menos de cero: traer más cascos que botellas no genera una línea
    // negativa, se resuelve por caja.
    const aCobrar = Math.max(0, input.cantidad - input.envasesDevueltos);
    if (aCobrar === 0) {
      return;
    }
    await this.agregarItem.execute({
      documentoId: input.documentoId,
      linea: {
        // SIN productoId: el envase no es un producto del catálogo y no tiene
        // stock propio. Si lo llevara, el descuento de stock le restaría
        // unidades a la bebida por segunda vez.
        descripcion: `Envase en garantía (${envase.nombre})`,
        cantidad: aCobrar,
        precioUnitarioBruto: envase.deposito,
        // SIN IVA: es una garantía que se devuelve, no una venta (Art. 28
        // inc. 3 del Reglamento del DL 825). Antes copiaba la tasa de la bebida.
        tasaIva: '0',
        garantiaEnvase: true,
      },
    });
  }
}
