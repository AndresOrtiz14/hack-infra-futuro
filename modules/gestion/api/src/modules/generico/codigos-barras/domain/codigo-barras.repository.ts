/**
 * Diccionario GLOBAL de códigos de barras (cruza tenants a propósito): solo
 * lleva el dato público del producto (ean → nombre/marca), jamás precios,
 * costos ni nada del negocio de un tenant.
 *
 * NADIE PISA LO QUE VEN LOS DEMÁS. Como es compartido, el nombre de un EAN que
 * ya está no se cambia nunca desde un negocio: se agrega lo que falta y se
 * cuenta el uso. Antes un negocio cualquiera podía reescribir el nombre que
 * los demás veían para un EAN (todos los que vinieron de Open Food Facts, que
 * son casi todos).
 */
export interface RegistroCodigoBarras {
  ean: string;
  nombre: string;
  marca: string | null;
  /** 'comunidad' = lo cargó un cliente de Gestio; 'off' = vino de Open Food Facts. */
  fuente: 'comunidad' | 'off';
  vecesUsado: number;
}

export abstract class CodigoBarrasRepository {
  abstract buscar(ean: string): Promise<RegistroCodigoBarras | null>;
  /**
   * Guarda el EAN SOLO si todavía no está. Si ya existe (o lo agregó otro
   * negocio un instante antes), no toca nada: el que llegó primero queda.
   */
  abstract agregarSiFalta(registro: RegistroCodigoBarras): Promise<void>;
  /** Suma un uso al EAN, sin tocar su nombre ni su marca. */
  abstract contarUso(ean: string): Promise<void>;
}
