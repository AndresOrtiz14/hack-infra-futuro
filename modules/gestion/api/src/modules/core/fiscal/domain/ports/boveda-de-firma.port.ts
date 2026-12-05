/**
 * DÓNDE QUEDA GUARDADO EL CERTIFICADO DE CADA NEGOCIO.
 *
 * Por qué hace falta guardarlo, si antes no lo guardábamos.
 *
 * SimpleAPI no almacena certificados: nos lo confirmaron por escrito. En cada
 * boleta hay que mandarle el archivo del certificado junto con el documento.
 * Mientras hubo un solo negocio, eso se resolvía poniendo el archivo en una
 * variable del servidor. Con varios negocios eso deja de servir, y no por
 * comodidad: la variable es UNA SOLA, así que el sistema le firmaría los
 * documentos de todos los clientes con el certificado de uno. Cada boleta
 * saldría con el RUT equivocado ante el SII.
 *
 * Así que el certificado se guarda cifrado, uno por negocio, y se abre solo en
 * el momento de firmar. La llave del cifrado NO está en la base: vive en una
 * variable del servidor, así que un respaldo filtrado de la base no alcanza
 * para usar los certificados de nadie.
 *
 * Lo que hay adentro es la firma del comerciante: con eso se emiten documentos
 * tributarios a su nombre. No se registra en ningún log, no sale en ninguna
 * respuesta de la API, y no se lo mostramos ni a él.
 */
export interface FirmaGuardada {
  /** El archivo `.pfx`, tal cual lo subió el comerciante. */
  pfx: Buffer;
  /** Su contraseña. Sin ella el archivo no se puede abrir. */
  password: string;
}

export abstract class BovedaDeFirmaPort {
  /** Guarda (o reemplaza) la firma del certificado indicado, cifrada. */
  abstract guardar(certificadoId: string, firma: FirmaGuardada): Promise<void>;

  /**
   * Devuelve la firma del certificado, o `null` si ese negocio todavía no la
   * subió. `null` NUNCA se debe reemplazar por la de otro lado: firmar con el
   * certificado de otro negocio es peor que no firmar.
   */
  abstract abrir(certificadoId: string): Promise<FirmaGuardada | null>;

  /**
   * Si la firma de ese certificado está guardada, sin abrirla.
   *
   * Existe para poder CONTAR lo que no se puede MOSTRAR. La pantalla necesita
   * decirle al comerciante si su certificado quedó completo o si solo entraron
   * sus datos públicos, y para eso alcanza un sí o un no.
   *
   * No se implementa como `(await abrir(id)) !== null`: eso descifraría el
   * archivo y la contraseña del comerciante en memoria cada vez que alguien
   * abre Configuración, para después botarlos. Lo que no se necesita, no se
   * descifra.
   */
  abstract tieneFirma(certificadoId: string): Promise<boolean>;
}
