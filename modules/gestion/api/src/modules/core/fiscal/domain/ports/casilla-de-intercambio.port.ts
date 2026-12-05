/**
 * LA CASILLA DE INTERCAMBIO.
 *
 * El correo donde otras empresas le mandan al comerciante los documentos que le
 * emiten. No es una casilla cualquiera: su dirección va estampada DENTRO de
 * cada DTE que emitimos, así que es pública y es la que el SII registró en la
 * postulación.
 *
 * Está como puerto porque el correo es la parte más frágil de todo esto: un
 * servidor que no responde, una casilla llena, una contraseña que rota. El caso
 * de uso no tiene que saber nada de eso, y las pruebas no tienen que hablar con
 * ningún servidor.
 */

export interface ArchivoAdjunto {
  nombre: string;
  /** El contenido en texto. Los DTE viajan en ISO-8859-1. */
  contenido: string;
}

export interface CorreoConDocumentos {
  /** Con qué identificarlo en la casilla para marcarlo después. */
  id: string;
  remitente: string;
  asunto: string;
  fecha: Date;
  /** Solo los adjuntos que parecen un envío de DTE. */
  adjuntos: ArchivoAdjunto[];
}

export interface RespuestaPorCorreo {
  para: string;
  asunto: string;
  cuerpo: string;
  adjuntos: ArchivoAdjunto[];
}

export abstract class CasillaDeIntercambioPort {
  /** Los correos sin leer que traen algún XML de DTE adjunto. */
  abstract documentosSinLeer(): Promise<CorreoConDocumentos[]>;

  abstract responder(respuesta: RespuestaPorCorreo): Promise<void>;

  /**
   * Marca el correo como atendido. Se llama DESPUÉS de contestar: si el proceso
   * muere entre una cosa y la otra, el correo se vuelve a procesar, y eso está
   * bien. Contestar dos veces el mismo envío es ruido; no contestarlo es
   * incumplir.
   */
  abstract marcarAtendido(id: string): Promise<void>;
}
