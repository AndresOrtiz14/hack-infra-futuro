import { ESPERA_MAXIMA_POR_UNA_CONEXION_MS, construirOpcionesTypeOrm } from './database.config';

describe('construirOpcionesTypeOrm', () => {
  /**
   * Sin este tope, el que pide una conexión cuando el pool está tomado espera
   * para siempre, y si lo que tiene el pool tomado también está esperando una
   * conexión, la API no contesta más y no se recupera sola (12-11-2026).
   */
  it('pedir una conexión a la base tiene tiempo máximo de espera', () => {
    const opciones = construirOpcionesTypeOrm() as { connectTimeoutMS?: number };

    expect(opciones.connectTimeoutMS).toBe(ESPERA_MAXIMA_POR_UNA_CONEXION_MS);
    expect(ESPERA_MAXIMA_POR_UNA_CONEXION_MS).toBeGreaterThan(0);
    // Más que eso y el que pidió ya se fue: el pedido estaría perdido igual.
    expect(ESPERA_MAXIMA_POR_UNA_CONEXION_MS).toBeLessThanOrEqual(30_000);
  });

  it('el esquema se gobierna con migraciones, nunca con auto-sync', () => {
    expect(construirOpcionesTypeOrm().synchronize).toBe(false);
  });
});
