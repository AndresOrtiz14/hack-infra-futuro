/** Las dos casillas del cliente que la ficha puede tener. */
export interface CorreosDelReceptor {
  /** Donde recibe sus facturas (la que declaró ante el SII). */
  intercambio: string | null;
  /** El correo de contacto de la ficha. Se usa si falta el de intercambio. */
  contacto: string | null;
}

/**
 * A DÓNDE SE LE MANDA LA FACTURA AL CLIENTE.
 *
 * Fiscal no sabe de clientes: el documento solo trae el RUT del receptor. La
 * ficha del cliente vive en `clientes`, y este puerto es el cruce.
 */
export abstract class CorreoDelReceptorPort {
  /** `null` si no hay cliente con ese RUT en el negocio. */
  abstract buscar(rut: string): Promise<CorreosDelReceptor | null>;
  /**
   * Anota el correo de intercambio en la ficha del cliente con ese RUT, para
   * que la próxima factura salga sola. `false` si no hay cliente con ese RUT.
   */
  abstract guardarIntercambio(rut: string, correo: string): Promise<boolean>;
}
