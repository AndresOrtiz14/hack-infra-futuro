import { ProveedorPos } from '../value-objects/proveedor-pos.vo';

/** Una máquina tal como la ve el proveedor. */
export interface MaquinaDelProveedor {
  /**
   * Con qué id se le mandan los cobros. En Mercado Pago es "modelo__serie"
   * ("NEWLAND_N950__N950NCB801293324"), y ese id completo es el que va en la
   * orden.
   */
  serial: string;
  /** El modelo, legible ("Newland N950"), si el proveedor lo cuenta. */
  modelo: string | null;
  /** La serie impresa en la etiqueta de la máquina, para que el dueño la reconozca. */
  serieEnLaEtiqueta: string;
  /** Si ya recibe cobros desde un sistema (PDV en Mercado Pago) o funciona sola. */
  modo: 'integrado' | 'normal';
}

/**
 * ELEGIR LA MÁQUINA DE UNA LISTA (M2-RF3).
 *
 * Mercado Pago lista las máquinas de la cuenta y deja pasarlas a modo integrado
 * por API. TUU no documenta ninguna de las dos: su adaptador lanza
 * `NoSePuedeListarException` / `NoSePuedeCambiarElModoException` y la pantalla
 * pide escribir la serie.
 */
export abstract class MaquinasDelProveedorPort {
  /** Todas las máquinas de la cuenta. `secreto` es el token de la conexión. */
  abstract listar(secreto: string): Promise<MaquinaDelProveedor[]>;

  /** Pasa la máquina a modo integrado. Después hay que reiniciarla. */
  abstract pasarAModoIntegrado(secreto: string, serial: string): Promise<void>;
}

export abstract class CatalogoDeMaquinasDelProveedor {
  abstract para(proveedor: ProveedorPos): MaquinasDelProveedorPort;
}
