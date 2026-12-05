import { RemitoRepository } from '../domain/repositories/remito.repository';
import { RemitoDTO, mapRemitoDTO } from './remito-dto';

export interface ListarRemitosDelPeriodoInput {
  desde: Date;
  hasta: Date;
}

/**
 * TODAS LAS GUÍAS DEL PERÍODO, no solo las que faltan por facturar.
 *
 * La pantalla de Despacho solo mostraba las pendientes: una guía facturada o
 * anulada desaparecía, y el comerciante no tenía dónde revisar qué despachó el
 * mes pasado ni a quién. Acá van todas las emitidas (por facturar, facturadas y
 * anuladas) con su estado; los borradores no, porque todavía no salió nada.
 *
 * Un período inválido (fechas que no se entienden, o al revés) responde vacío
 * en vez de reventar, igual que los listados por período de Reportes y Stock.
 */
export class ListarRemitosDelPeriodoUseCase {
  constructor(private readonly remitos: RemitoRepository) {}

  async execute(input: ListarRemitosDelPeriodoInput): Promise<RemitoDTO[]> {
    const { desde, hasta } = input;
    if (Number.isNaN(desde.getTime()) || Number.isNaN(hasta.getTime()) || desde > hasta) {
      return [];
    }
    const remitos = await this.remitos.delPeriodo(desde, hasta);
    return remitos.map(mapRemitoDTO);
  }
}
