import { RcofEnvio } from '../../../domain/entities/rcof-envio.entity';
import { RcofEnvioRepository } from '../../../domain/repositories/rcof-envio.repository';

/** Para los specs, igual que el resto de los in-memory de este módulo. */
export class InMemoryRcofEnvioRepository implements RcofEnvioRepository {
  private readonly envios = new Map<string, RcofEnvio>();

  async guardar(envio: RcofEnvio): Promise<void> {
    // Emula `UQ_rcof_en_vuelo_por_dia` (P5): una fila NUEVA no puede reservar
    // un día que ya tiene un envío en vuelo. Sin esto, el spec del doble
    // proceso pasaría acá y fallaría contra Postgres, que es al revés de lo
    // que un doble debe hacer. Actualizar la fila propia (mismo id) sí se
    // puede: es el paso de 'enviando' a 'enviado'.
    const esNueva = !this.envios.has(envio.id.toString());
    const enVuelo = ['enviando', 'enviado'];
    if (
      esNueva &&
      enVuelo.includes(envio.estado) &&
      [...this.envios.values()].some((otro) => otro.dia === envio.dia && enVuelo.includes(otro.estado))
    ) {
      throw Object.assign(
        new Error('duplicate key value violates unique constraint "UQ_rcof_en_vuelo_por_dia"'),
        { code: '23505' },
      );
    }
    this.envios.set(envio.id.toString(), envio);
  }

  async delDia(dia: string): Promise<RcofEnvio[]> {
    return [...this.envios.values()]
      .filter((e) => e.dia === dia)
      .sort((a, b) => a.secuencia - b.secuencia);
  }

  async pendientesDeVeredicto(): Promise<RcofEnvio[]> {
    return [...this.envios.values()]
      .filter((e) => e.estado === 'enviado')
      .sort((a, b) => a.enviadoEn.getTime() - b.enviadoEn.getTime());
  }

  async atascadosEnEnvio(limite: Date): Promise<RcofEnvio[]> {
    return [...this.envios.values()]
      .filter((e) => e.estado === 'enviando' && e.enviadoEn.getTime() <= limite.getTime())
      .sort((a, b) => a.enviadoEn.getTime() - b.enviadoEn.getTime());
  }
}
