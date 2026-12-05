import { RemitoRepository } from '../domain/repositories/remito.repository';
import { RemitoDTO, mapRemitoDTO } from './remito-dto';

/** Remitos emitidos aún sin factura asociada (los que ventas puede facturar). */
export class ListarRemitosPendientesFacturarUseCase {
  constructor(private readonly remitos: RemitoRepository) {}

  async execute(): Promise<RemitoDTO[]> {
    const pendientes = await this.remitos.pendientesDeFacturar();
    return pendientes.map(mapRemitoDTO);
  }
}
