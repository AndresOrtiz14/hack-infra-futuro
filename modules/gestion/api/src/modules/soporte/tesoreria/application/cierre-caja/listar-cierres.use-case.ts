import { CierreDelHistorial, FiltrosDelHistorial, HistorialDeCierresPort } from '../ports/historial-de-cierres.port';

/** Cuántos cierres trae la pantalla. Dos meses de un local que cierra a diario. */
const LIMITE_MAXIMO = 60;
/** Para exportar el mes entero del contador. */
const LIMITE_MAXIMO_EXPORT = 500;

/**
 * El historial de cierres, del más nuevo al más viejo, con filtros (C5-RF4):
 * por cuenta, por fechas, por quién cerró, y solo los que descuadraron. Para
 * que el dueño revise cómo vienen cuadrando los días sin pedirle nada a nadie,
 * y para que el contador se lleve el mes en un CSV.
 */
export class ListarCierresUseCase {
  constructor(private readonly historial: HistorialDeCierresPort) {}

  async execute(filtros: FiltrosDelHistorial, limite?: number): Promise<CierreDelHistorial[]> {
    const tope = filtros.desde && filtros.hasta ? LIMITE_MAXIMO_EXPORT : LIMITE_MAXIMO;
    const acotado = Math.max(1, Math.min(Math.trunc(limite ?? 30), tope));
    return this.historial.listar(filtros, acotado);
  }
}
