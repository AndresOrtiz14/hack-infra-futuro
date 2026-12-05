import { ReceptorDte } from '../datos-dte-origen';

/**
 * A QUIÉN VA LA GUÍA DE DESPACHO: los datos tributarios del cliente.
 *
 * `null` si el cliente no existe o no tiene lo que el SII pide para recibir un
 * documento (RUT y razón social). Ahí la guía sale interna.
 */
export abstract class ReceptorDeLaGuiaPort {
  abstract delCliente(clienteId: string): Promise<ReceptorDte | null>;
}
