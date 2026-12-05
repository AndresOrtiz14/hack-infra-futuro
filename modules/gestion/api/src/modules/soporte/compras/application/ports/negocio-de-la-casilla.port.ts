/**
 * DE QUIÉN ES UNA DIRECCIÓN DE LA CASILLA.
 *
 * Cada negocio recibe sus facturas en `<su subdominio>@<dominio de la casilla>`,
 * por ejemplo `donclaudiominimarket@facturas.higestio.com`. La dirección dice
 * de quién es el correo sin depender de que el negocio haya anotado su RUT.
 */
export abstract class NegocioDeLaCasillaPort {
  /** El id del negocio dueño de esa dirección, o null si no es de nadie. */
  abstract porDireccion(direccion: string): Promise<string | null>;

  /** La dirección del negocio activo, para mostrársela. */
  abstract direccionDelNegocio(): Promise<string | null>;
}
