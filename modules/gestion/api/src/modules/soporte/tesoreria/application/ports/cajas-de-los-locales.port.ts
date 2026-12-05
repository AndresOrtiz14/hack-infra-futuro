/** De qué local es una caja, con su nombre. */
export interface LocalDeLaCaja {
  sucursalId: string;
  nombre: string;
}

/**
 * De qué local es cada cuenta, SIN la frontera del local de la sesión
 * (24-10-2026): para llevar plata de un local a otro hay que ver la caja del
 * otro. `null` para la cuenta del negocio (banco, billetera) o la que no existe.
 */
/** Una caja de un local, para elegir adónde llevar la plata. Sin saldo. */
export interface CajaDeUnLocal {
  id: string;
  nombre: string;
  sucursalId: string;
  local: string;
}

export abstract class CajasDeLosLocalesPort {
  abstract localesDe(cuentaIds: readonly string[]): Promise<Map<string, LocalDeLaCaja | null>>;
  /** Las cajas activas de los locales abiertos del negocio, menos las de `salvoDe`. */
  abstract cajas(salvoDe: string | null): Promise<CajaDeUnLocal[]>;
}
