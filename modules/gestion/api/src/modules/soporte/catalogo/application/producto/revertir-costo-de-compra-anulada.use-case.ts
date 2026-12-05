import { ProductoRepository, ResultadoReversionDelCosto } from '../../domain/repositories/producto.repository';

/**
 * Al anular una compra, deshace lo que cada una de sus líneas le hizo al costo
 * (ver `decidirReversionDelCosto`).
 *
 * Las líneas se identifican igual que en el kardex y en la ponderación:
 * `compra:{facturaId}:{índice}`. La línea que nunca ponderó (sin precio,
 * negocio que lleva el costo a mano) no tiene aporte y se salta sola.
 */
export class RevertirCostoDeCompraAnuladaUseCase {
  constructor(private readonly productos: ProductoRepository) {}

  async execute(input: { compraId: string; lineas: number }): Promise<ResultadoReversionDelCosto[]> {
    const resultados: ResultadoReversionDelCosto[] = [];
    for (let indice = 0; indice < input.lineas; indice++) {
      resultados.push(await this.productos.revertirCostoDeCompraAtomico(`compra:${input.compraId}:${indice}`));
    }
    return resultados;
  }
}
