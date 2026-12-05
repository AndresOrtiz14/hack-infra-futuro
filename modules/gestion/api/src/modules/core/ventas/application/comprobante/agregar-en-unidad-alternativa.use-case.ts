import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { AgregarLineaVentaUseCase } from './agregar-linea-venta.use-case';
import { UnidadAlternativaPort } from '../ports/unidad-alternativa.port';
import { ProductoSinUnidadAlternativaException } from '../../ventas.exceptions';

export interface AgregarEnUnidadAlternativaInput {
  documentoId: string;
  productoId: string;
  /** Cuántas de la unidad alternativa se lleva (tres paltas). */
  cantidad: number;
}

/**
 * Agrega una línea vendiendo el producto EN SU SEGUNDA UNIDAD.
 *
 * "Tres paltas" cuando el producto se lleva por kilo. Mismo criterio que el
 * pack: LA LÍNEA SE GUARDA EN LA UNIDAD BASE, así el stock descuenta los 0,75 kg
 * que de verdad salieron de la góndola y el documento declara la cantidad real.
 * Nada río abajo se entera de que existe una segunda unidad.
 *
 * El precio se reparte igual que en el pack: el unitario se redondea hacia
 * arriba y la diferencia va al descuento de la línea, para que el total sea
 * EXACTO (tres paltas a $600 son $1.800, no $1.799 ni $1.801).
 */
export class AgregarEnUnidadAlternativaUseCase {
  constructor(
    private readonly agregarItem: AgregarLineaVentaUseCase,
    private readonly unidades: UnidadAlternativaPort,
  ) {}

  async execute(input: AgregarEnUnidadAlternativaInput): Promise<void> {
    const alternativa = await this.unidades.consultar(input.productoId);
    if (alternativa === null) {
      throw new ProductoSinUnidadAlternativaException(input.productoId);
    }
    const cantidadBase = alternativa.equivalencia * input.cantidad;
    const totalLinea = alternativa.precio * input.cantidad;
    const precioUnitario = Math.ceil(totalLinea / cantidadBase);
    const descuento = Math.round(precioUnitario * cantidadBase - totalLinea);

    await this.agregarItem.execute({
      documentoId: input.documentoId,
      linea: {
        productoId: UniqueEntityId.desde(input.productoId).toString(),
        // Lo que el cliente pidió, dicho como lo pidió: el documento muestra
        // "3 unidad" aunque por dentro cobre 0,75 kg.
        descripcion: `${alternativa.nombre} (${input.cantidad} ${alternativa.unidad})`,
        cantidad: cantidadBase,
        precioUnitarioBruto: precioUnitario,
        // Redondeo, no rebaja (ver `LineaVentaInput.redondeo`).
        descuento,
        redondeo: descuento,
        tasaIva: alternativa.tasaIva,
      },
    });
  }
}
