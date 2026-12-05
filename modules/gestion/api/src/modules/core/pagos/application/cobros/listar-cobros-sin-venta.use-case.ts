import { IntentoCobroPosRepository } from '../../domain/repositories/intento-cobro-pos.repository';
import { LecturaCobroPos, LectorDeCobroPos } from '../lectura-cobro-pos';
import { ventaQuedoHecha } from '../ports/monto-de-la-venta.port';

export interface CobroSinVenta extends LecturaCobroPos {
  /** Desde cuándo está en la bandeja. */
  sinVentaDesde: string;
}

/**
 * LA BANDEJA DE COBROS SIN VENTA (M0-RF6): la máquina cobró y la venta no quedó
 * hecha. Es plata del cliente sin boleta, y alguien tiene que resolverla
 * (emitir la venta o devolver el pago).
 *
 * Un cobro sale solo de la bandeja cuando su venta queda hecha: la lista mira
 * el estado de la venta en el momento, no una marca que haya que acordarse de
 * limpiar. La excepción es el cobro cancelado que el cliente igual pagó cuando
 * la venta ya tenía otro cobro: esa plata sobra aunque la venta esté hecha.
 */
export class ListarCobrosSinVentaUseCase {
  constructor(
    private readonly intentos: IntentoCobroPosRepository,
    private readonly lector: LectorDeCobroPos,
  ) {}

  async execute(): Promise<CobroSinVenta[]> {
    const enBandeja = await this.intentos.listarSinVenta();
    const lecturas = await this.lector.leerVarios(enBandeja);
    const resultado: CobroSinVenta[] = [];
    lecturas.forEach((lectura, indice) => {
      const desde = enBandeja[indice].sinVentaDesde;
      // El cancelado que el cliente igual pagó no es de su venta (la cobró
      // otro): que la venta esté hecha no lo resuelve.
      const pagoDeMas = lectura.estado === 'cancelado';
      if (desde !== null && (pagoDeMas || !ventaQuedoHecha(lectura.venta?.estado))) {
        resultado.push({ ...lectura, sinVentaDesde: desde.toISOString() });
      }
    });
    return resultado;
  }
}
