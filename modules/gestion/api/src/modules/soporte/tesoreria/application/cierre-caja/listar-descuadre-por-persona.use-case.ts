import {
  DescuadreDeUnaPersona,
  HistorialDeDescuadresPort,
} from '../ports/descuadre-por-persona.port';

/** Un mes es el período natural: el dueño revisa esto cuando cierra el mes. */
const DIAS_POR_DEFECTO = 30;
const DIAS_MAXIMO = 365;

/**
 * Quién viene cuadrando y quién no, de los últimos días. No acusa a nadie: da
 * el dato para conversarlo, que es lo que hoy el dueño no tiene.
 */
export class ListarDescuadrePorPersonaUseCase {
  constructor(private readonly historial: HistorialDeDescuadresPort) {}

  async execute(dias?: number): Promise<DescuadreDeUnaPersona[]> {
    const acotado = Math.max(1, Math.min(Math.trunc(dias ?? DIAS_POR_DEFECTO), DIAS_MAXIMO));
    return this.historial.porPersona(acotado);
  }
}
