import { ClaveProveedorPos } from '../../domain/value-objects/proveedor-pos.vo';

/** Todo lo que el cobro necesita saber de una máquina para hablarle. */
export interface MaquinaResuelta {
  terminalId: string;
  /** Como la ve el cajero ("Caja 1"). */
  nombre: string;
  proveedor: ClaveProveedorPos;
  /** La serie de la máquina ante su proveedor. */
  serial: string;
  /** La credencial del comercio ante el proveedor, ya descifrada. `null` en el simulado. */
  credencial: string | null;
  /** El local de la máquina. `null` = todavía no se le asignó uno. */
  sucursalId: string | null;
  /** La cuenta de caja donde entra lo que cobra ("Mercado Pago por cobrar"). */
  cuentaId: string | null;
  /** Apagada = no recibe cobros nuevos, pero sus cobros vivos se siguen consultando. */
  activa: boolean;
}

/**
 * DE DÓNDE SALE LA MÁQUINA Y SU CREDENCIAL.
 *
 * Mandar, consultar y cancelar pasan SIEMPRE por acá, nunca por el repositorio
 * de terminales: así la credencial puede venir de la terminal (hoy, la API key
 * guardada en cada una) o de la conexión del negocio con su proveedor (OAuth de
 * Mercado Pago, API key de TUU por comercio) cambiando solo el adaptador.
 *
 * Devuelve también las máquinas apagadas: un cobro vivo de una máquina que se
 * apagó se tiene que poder seguir consultando hasta que termine.
 */
export abstract class ResolverMaquinaPort {
  abstract resolver(terminalId: string): Promise<MaquinaResuelta | null>;
}
