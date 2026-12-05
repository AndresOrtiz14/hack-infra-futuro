/**
 * LO QUE SE LE MANDÓ AL CLIENTE DE CADA DOCUMENTO.
 *
 * `pendiente`: se tomó la llave y se está armando el correo (si se queda así,
 * el proceso se cayó en el medio; se puede mandar a mano). `enviado`: salió.
 * `sin_correo`: el cliente no tiene correo cargado. `fallo`: el servicio de
 * correo no lo aceptó.
 */
export type EstadoDelEnvioAlReceptor = 'pendiente' | 'enviado' | 'sin_correo' | 'fallo';

export interface EnvioAlReceptor {
  dteId: string;
  documentoOrigenId: string;
  estado: EstadoDelEnvioAlReceptor;
  /** A dónde salió (o a dónde se intentó). `null` sin correo. */
  correo: string | null;
  intentos: number;
  /** Por qué no salió, en palabras del comerciante. */
  motivo: string | null;
  enviadoEn: Date | null;
  actualizadoEn: Date;
}

export abstract class EnvioAlReceptorRepository {
  /**
   * TOMA LA LLAVE DEL DOCUMENTO para el envío automático: `true` solo la
   * primera vez. El evento de aceptación llega dos veces (camino rápido y
   * buzón), y el segundo reparto encuentra la fila puesta y no manda nada.
   * Lo decide el índice único de la tabla, no un "preguntar y después escribir".
   */
  abstract reclamar(dteId: string, documentoOrigenId: string, ahora: Date): Promise<boolean>;
  /** Escribe cómo quedó el envío (crea la fila si no estaba). */
  abstract anotar(envio: EnvioAlReceptor): Promise<void>;
  abstract delDocumento(dteId: string): Promise<EnvioAlReceptor | null>;
  /**
   * Cuenta un reenvío a mano de ese documento en el día chileno `dia`, si no
   * pasa de `tope`. `false` si ya se reenvió `tope` veces ese día. La fila del
   * envío tiene que existir. Atómico: dos clics a la vez no pasan los dos.
   */
  abstract contarReenvio(dteId: string, dia: string, tope: number): Promise<boolean>;
}
