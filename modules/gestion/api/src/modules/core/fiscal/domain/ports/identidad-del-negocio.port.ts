/**
 * AVISARLE A LA FICHA DEL NEGOCIO QUE EL SII CONFIRMÓ SU RUT.
 *
 * El archivo de folios (CAF) viene FIRMADO POR EL SII y adentro dice para qué
 * RUT se emitió. Eso no lo escribió el comerciante: lo puso el SII. Tener ese
 * archivo prueba bastante más que saberse el número de memoria, y llega mucho
 * antes que el primer documento aceptado.
 *
 * Es un puerto para que fiscal no le hable directo al módulo de configuración:
 * fiscal avisa, y del otro lado alguien decide qué hacer con el aviso.
 */
export type ResultadoDeLaConfirmacion = 'sellado' | 'ya_estaba' | 'rut_no_coincide' | 'sin_rut';

export abstract class IdentidadDelNegocioPort {
  /**
   * Deja constancia de que el SII emitió folios para `rutEmisor`.
   *
   * Devuelve `rut_no_coincide` cuando el archivo es de OTRA empresa, que es el
   * caso que hay que poder avisar: subir el CAF del vecino no puede confirmar
   * el RUT propio.
   */
  abstract confirmarConCaf(
    rutEmisor: string,
    razonSocial: string | null,
  ): Promise<ResultadoDeLaConfirmacion>;

  /**
   * Deja constancia de que el certificado digital del negocio está a nombre de
   * `rutTitular`.
   *
   * OJO: en Chile el certificado es de una PERSONA, no de una empresa. Coincide
   * con el RUT del negocio solo cuando este factura con RUT de persona; en una
   * empresa lo normal es que sea el de su representante legal.
   *
   * Por eso `rut_no_coincide` NO es un error: significa "firma otra persona", y
   * lo único que implica es que este certificado no prueba nada del negocio.
   */
  abstract confirmarConCertificado(
    rutTitular: string,
    nombreTitular: string | null,
  ): Promise<ResultadoDeLaConfirmacion>;

  /**
   * El RUT que el negocio tiene cargado en Configuración, para poder decirle
   * en el mensaje cuál es el suyo cuando sube folios de otro. `null` si no lo
   * cargó o si quien implementa el puerto no lo sabe.
   */
  rutDelNegocio(): Promise<string | null> {
    return Promise.resolve(null);
  }
}
