import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { AgregarLineaVentaUseCase } from './agregar-linea-venta.use-case';
import { PackDeProductoPort } from '../ports/pack-de-producto.port';
import { ProductoSinPackException } from '../../ventas.exceptions';

export interface AgregarPackInput {
  documentoId: string;
  productoId: string;
  /** Cuántos packs lleva. Entero: medio pack no existe. */
  packs: number;
}

/**
 * Agrega una línea vendiendo el producto POR PACK.
 *
 * LA LÍNEA SE GUARDA EN UNIDADES, no en packs: `cantidad` son las unidades que
 * se lleva el cliente. Es lo que hace que todo lo demás siga funcionando sin
 * enterarse — el stock descuenta lo que corresponde y el documento que ve el SII
 * declara la cantidad real, que es lo que exige.
 *
 * El precio del pack se reparte entre las unidades y lo que no divide exacto va
 * al DESCUENTO de la línea, que ya existe. Así el total de la línea es EXACTO
 * (el precio del pack, al peso) sin inventar un precio unitario con decimales
 * que después no cuadra.
 */
export class AgregarPackUseCase {
  constructor(
    private readonly agregarItem: AgregarLineaVentaUseCase,
    private readonly packs: PackDeProductoPort,
  ) {}

  async execute(input: AgregarPackInput): Promise<void> {
    const pack = await this.packs.consultar(input.productoId);
    if (pack === null) {
      throw new ProductoSinPackException(input.productoId);
    }
    const unidades = pack.unidades * input.packs;
    const totalLinea = pack.precio * input.packs;
    // Se redondea el unitario HACIA ARRIBA y la diferencia se descuenta: así el
    // descuento nunca es negativo, que es lo único que el dominio no acepta.
    const precioUnitario = Math.ceil(totalLinea / unidades);
    const descuento = precioUnitario * unidades - totalLinea;

    await this.agregarItem.execute({
      documentoId: input.documentoId,
      linea: {
        productoId: UniqueEntityId.desde(input.productoId).toString(),
        descripcion: `${pack.nombre} (pack de ${pack.unidades})`,
        cantidad: unidades,
        precioUnitarioBruto: precioUnitario,
        // Lo que no divide exacto es redondeo, no rebaja: no cuenta para el
        // tope del descuento ni le quita la promoción.
        descuento,
        redondeo: descuento,
        tasaIva: pack.tasaIva,
      },
    });
  }
}
