import { Injectable } from '@nestjs/common';
import { NombresDeUsuariosQuery } from '../../../identidad/infrastructure/persistence/typeorm/nombres-de-usuarios.query';
import {
  CobroDeTarjetaDelTurno,
  CobrosDeTarjetaDelTurnoPort,
} from '../../application/ports/cobros-de-tarjeta-del-turno.port';
import { CobrosDeTarjetaDelTurnoQuery } from '../persistence/typeorm/cobros-de-tarjeta-del-turno.query';

/**
 * Junta los cobros de tarjeta del turno (tesorería) con el NOMBRE de quien
 * cobró (identidad). Mismo patrón que el historial de cierres: dos consultas
 * en lote, cada módulo lee su propia tabla.
 */
@Injectable()
export class IdentidadCobrosDeTarjetaAdapter implements CobrosDeTarjetaDelTurnoPort {
  constructor(
    private readonly cobros: CobrosDeTarjetaDelTurnoQuery,
    private readonly usuarios: NombresDeUsuariosQuery,
  ) {}

  async listar(params: { desde: Date; hasta: Date; sucursalId: string | null }): Promise<CobroDeTarjetaDelTurno[]> {
    const filas = await this.cobros.listar(params.desde, params.hasta, params.sucursalId);
    const ids = filas.map((f) => f.usuarioId).filter((id): id is string => Boolean(id));
    const nombres = ids.length > 0 ? await this.usuarios.nombresDe(ids) : new Map<string, string>();
    return filas.map((f) => ({
      cobroId: f.cobroId,
      fecha: f.fecha,
      monto: f.monto,
      medio: f.medio,
      documento: f.documento,
      cobradoPor: (f.usuarioId && nombres.get(f.usuarioId)) || null,
      anulado: f.anulado,
      ...(f.devolucion ? { devolucion: true } : {}),
    }));
  }
}
