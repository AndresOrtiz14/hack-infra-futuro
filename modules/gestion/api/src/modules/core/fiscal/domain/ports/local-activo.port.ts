

/**
 * El local desde el que se está emitiendo, visto desde fiscal.
 *
 * Le interesan dos cosas: su código ante el SII (`CdgSIISucur`), que es lo que
 * identifica al local en el documento, y su dirección, que es la que va como
 * origen (`DirOrigen`, `CmnaOrigen`). Nada más de la sucursal le importa a
 * fiscal, y por eso el puerto no expone nada más.
 */
export abstract class LocalActivoPort {
  /** `null` en la casa matriz, en el consolidado, o si el local no tiene código cargado. */
  abstract codigoSii(): Promise<string | null>;

  /**
   * La dirección y la comuna del local, o `null` si el documento tiene que ir
   * con la del negocio: en la casa matriz, en el consolidado, o si al local le
   * falta la dirección o la comuna.
   */
  abstract direccion(): Promise<{ direccion: string; comuna: string } | null>;
}
