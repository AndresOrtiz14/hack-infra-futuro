import { http } from './client'

/**
 * EN QUÉ VAN LAS BOLETAS DEL NEGOCIO, Y EMITIR LAS QUE QUEDARON SIN BOLETA.
 *
 * Vive aparte de `fiscal.ts` (la cara del módulo que emite, que no se toca):
 * esto solo pregunta cuántas están trabadas y devuelve a la cola, con el
 * reintento que ya existía en el servidor, las ventas que se cobraron sin su
 * documento. Un servidor anterior no tiene estas rutas: quien llama trata el
 * error como "no se sabe".
 */

export interface EstadoDeLasBoletas {
  /** Documentos que pasaron su plazo sin llegar al SII, o salieron y no se sabe si llegaron. */
  trabadas: number
  /** Ventas cobradas cuyo documento nunca se armó (casi siempre por falta de folios). */
  sinBoleta: number
  /** De esas, las que el sistema dejó de intentar solo: se emiten con el botón. */
  paraEmitir: number
}

export interface ResultadoDeEmitir {
  /** Las que volvieron a la cola: salen con su boleta en el próximo minuto. */
  emitidas: number
  /** Las que siguen esperando porque faltan folios de su documento. */
  sinFolios: number
}

/** Un envío al SII que salió y el SII no contestó si lo recibió: sus folios esperan. */
export interface EnvioEnDuda {
  sobreId: string
  /** 'boleta' o 'dte' (facturas y notas). */
  tipoSobre: string
  /** Cuándo salió, ISO. */
  enviadoEn: string
  cantidadDocumentos: number
  documentos: Array<{ tipoDte: number; folio: number | null; ventaId: string | null }>
}

/**
 * Un envío que el SII recibió y que, después de unas 48 consultas, todavía no
 * dice si acepta: el sistema dejó de preguntar solo y sus documentos esperan.
 */
export interface EnvioSinRespuesta extends EnvioEnDuda {
  /** El número de seguimiento del SII: con él se busca el envío en sii.cl. */
  trackId: string | null
  /** La última vez que se le preguntó al SII, ISO. */
  ultimaConsultaEn: string | null
  /**
   * Lo que contestó el SII, si contestó (R1.5): con texto, el SII sí respondió
   * y el envío quedó para revisión; null, no contestó en 48 horas. Un servidor
   * anterior no lo manda.
   */
  glosa?: string | null
}

/** Lo que responde "Volver a consultar": el envío queda esperando la próxima consulta. */
export interface EnvioReconsultado {
  sobreId: string
  estado: string
  proximaConsultaEn: string | null
}

/**
 * Lo que responde "Revisar con el SII" de un envío en revisión (F5.5 del ciclo
 * fiscal): cuántos documentos vuelven a la cola con su mismo folio y cuántos
 * quedaron rechazados (el SII no los recibió cuatro veces).
 */
export interface EnvioEnRevisionResuelto {
  sobreId: string
  estado: string
  trackId: string | null
  documentosALaCola?: number
  documentosRechazados?: number
}

/** Lo que el administrador vio en el SII: llegó (con su número de seguimiento) o no aparece. */
export type LoQueDiceElSii = { llego: true; trackId: string } | { llego: false }

export const boletasApi = {
  estado: () => http.get<EstadoDeLasBoletas>('/fiscal/boletas/estado'),
  /** Sin `ventaIds`, todas las que quedaron sin boleta. Solo administradores. */
  emitirSinBoleta: (ventaIds?: string[]) =>
    http.post<ResultadoDeEmitir>('/fiscal/boletas/emitir-sin-boleta', ventaIds ? { ventaIds } : {}),
  /**
   * Los envíos que el SII no contestó, con sus folios. Solo administradores. Un
   * servidor anterior no tiene la ruta: quien llama lo trata como "ninguno".
   */
  enviosEnDuda: () => http.get<EnvioEnDuda[]>('/fiscal/boletas/envios-en-duda'),
  /**
   * "REVISAR CON EL SII": lo que el administrador vio en el sitio del SII. Es la
   * acción que ya existía en el servidor para resolver un envío en duda; no
   * habla con el SII, anota lo que la persona vio. Llegó: sigue su camino con
   * ese número. No llegó: sus folios salen en un envío nuevo, sin gastar otros.
   */
  revisarEnvio: (sobreId: string, visto: LoQueDiceElSii) =>
    http.post<{ sobreId: string; estado: string }>(`/fiscal/procesos/sobres/${sobreId}/resolver-envio`, visto),
  /**
   * Los envíos que el SII recibió y no contestó (unas 48 consultas sin
   * veredicto). Solo administradores. Un servidor anterior no tiene la ruta:
   * quien llama lo trata como "ninguno".
   */
  enviosSinRespuesta: () => http.get<EnvioSinRespuesta[]>('/fiscal/boletas/envios-sin-respuesta'),
  /**
   * "REVISAR CON EL SII" DE UN ENVÍO EN REVISIÓN (F5.5): el SII contestó algo
   * (un 106, un VOF) y el envío no se procesó. `llego: false` lo da por no
   * recibido y sus documentos vuelven a salir con su mismo folio; `llego: true`
   * lo vuelve a consultar (el sobre ya tiene su número de seguimiento). Solo
   * administradores. 409 `TRANSICION_SOBRE_INVALIDA` si ya no está en revisión.
   */
  resolverEnvioEnRevision: (sobreId: string, visto: { llego: boolean; motivo?: string }) =>
    http.post<EnvioEnRevisionResuelto>(`/fiscal/procesos/sobres/${sobreId}/resolver-envio`, visto),
  /**
   * "VOLVER A CONSULTAR": el sistema le vuelve a preguntar al SII por ese envío
   * en su próxima vuelta. Sin cuerpo; tocarlo dos veces da lo mismo. 409 si el
   * envío ya tiene respuesta del SII.
   */
  reconsultarEnvio: (sobreId: string) =>
    http.post<EnvioReconsultado>(`/fiscal/procesos/sobres/${sobreId}/reconsultar`),
}
