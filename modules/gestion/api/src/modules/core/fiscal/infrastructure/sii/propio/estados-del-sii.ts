/**
 * LO QUE CONTESTA EL SII CUANDO SE LE PREGUNTA POR UN ENVÍO, Y CÓMO SE LEE.
 *
 * Hallazgo F4.8 del ciclo fiscal del 01-12. Cada canal tenía su lista a medias:
 * en facturas, RPT, VOF, RCO y 106 quedaban "en proceso" y se volvía a preguntar
 * durante 48 horas por algo que el SII ya había contestado; en boletas, todo lo
 * que terminaba y no era EPR se leía como rechazo, y RPT ("repetido") anulaba
 * el dinero de una venta que el SII sí tiene.
 *
 * Una sola tabla para los dos canales (los códigos son los mismos), con lo que
 * significa cada uno. La fuente es el enum de la consulta de estado del envío
 * del canal de boletas (`docs/PLAN-SET-DE-PRUEBAS.md`, 1.4), más lo que salió
 * emitiendo de verdad contra certificación en septiembre de 2026 (ver
 * `LOS_ESTADOS` en `upload-factura-sii.ts`).
 *
 * LA REGLA PARA LO QUE NO SE SABE: ni aceptado ni rechazado. Aceptar a ciegas
 * da por bueno un documento que el SII no tiene; rechazar a ciegas quema el
 * folio y anula el dinero de una venta que sí entró. Lo que no está en la
 * tabla va a revisión, igual que lo que está pero no deja saber qué pasó.
 */

/**
 * - `en_proceso`: el SII todavía no termina, o la consulta misma falló. Se
 *   vuelve a preguntar a su ritmo.
 * - `procesado`: terminó. Lo que pasó con cada documento lo dicen los números.
 * - `con_reparos`: terminó y el envío entró, con observaciones.
 * - `rechazado`: el SII ya dijo que no.
 * - `revisar`: el SII contestó algo que no deja decidir solo. Deja de
 *   preguntarse y se le avisa al administrador.
 */
export type LecturaDelEnvio = 'en_proceso' | 'procesado' | 'con_reparos' | 'rechazado' | 'revisar';

export const ESTADOS_DEL_ENVIO: Record<string, { significa: string; lectura: LecturaDelEnvio }> = {
  REC: { significa: 'el SII recibió el envío', lectura: 'en_proceso' },
  SOK: { significa: 'el esquema del archivo está bien', lectura: 'en_proceso' },
  CRT: { significa: 'la carátula está bien', lectura: 'en_proceso' },
  FOK: { significa: 'la firma está bien', lectura: 'en_proceso' },
  // PDR en el canal de factura y PRD en el de boleta: el mismo "en proceso".
  PDR: { significa: 'el SII todavía lo está procesando', lectura: 'en_proceso' },
  PRD: { significa: 'el SII todavía lo está procesando', lectura: 'en_proceso' },
  '-11': { significa: 'el SII todavía no tiene el resultado', lectura: 'en_proceso' },
  // Los de la sesión: falló la consulta, no el envío.
  '001': { significa: 'la consulta no se pudo hacer: la sesión con el SII no está activa', lectura: 'en_proceso' },
  '002': { significa: 'la consulta no se pudo hacer: la sesión con el SII no está activa', lectura: 'en_proceso' },
  '003': { significa: 'la consulta no se pudo hacer: la sesión con el SII no existe', lectura: 'en_proceso' },

  EPR: { significa: 'el SII terminó de procesarlo', lectura: 'procesado' },
  RPR: { significa: 'aceptado con reparos: entró, pero el SII tiene algo que observar', lectura: 'con_reparos' },

  RCH: { significa: 'rechazado por errores en la información', lectura: 'rechazado' },
  RCO: { significa: 'rechazado por errores de consistencia', lectura: 'rechazado' },
  RSC: { significa: 'rechazado: el esquema del archivo está mal', lectura: 'rechazado' },
  RCT: { significa: 'rechazado: la carátula está mal', lectura: 'rechazado' },
  RFR: { significa: 'rechazado: la firma está mal', lectura: 'rechazado' },

  // REPETIDO NO ES RECHAZO: el SII ya tiene ese envío. Sus documentos pueden
  // estar aceptados desde el primero; anularlos acá anularía ventas válidas.
  RPT: { significa: 'el SII dice que ese envío ya lo tenía (repetido)', lectura: 'revisar' },
  VOF: { significa: 'el SII no encontró el archivo del envío', lectura: 'revisar' },
  // El que firma no tiene permiso: el envío no se procesó. Es un trámite en el
  // SII, y qué hacer con esos documentos lo decide una persona.
  '106': { significa: 'el RUT que firma no tiene permiso de envío por esta empresa', lectura: 'revisar' },
};

export function lecturaDelEnvio(estado: string): LecturaDelEnvio {
  return ESTADOS_DEL_ENVIO[estado]?.lectura ?? 'revisar';
}

/** Lo que significa un estado, para mostrarlo. El desconocido se dice desconocido. */
export function significadoDelEstado(estado: string): string {
  return ESTADOS_DEL_ENVIO[estado]?.significa ?? `el SII contestó "${estado}", que no sabemos leer`;
}

/** El estado de UN documento dentro del detalle del envío (`detalle_rep_rech`). */
export type LecturaDelDocumento = 'aceptado' | 'aceptado_con_reparos' | 'rechazado' | 'revisar';

export const ESTADOS_DEL_DOCUMENTO: Record<string, { significa: string; lectura: LecturaDelDocumento }> = {
  DOK: { significa: 'aceptado', lectura: 'aceptado' },
  RPR: { significa: 'aceptado con reparos', lectura: 'aceptado_con_reparos' },
  RLV: { significa: 'aceptado con reparos leves', lectura: 'aceptado_con_reparos' },
  RCH: { significa: 'rechazado', lectura: 'rechazado' },
};

export function lecturaDelDocumento(estado: string): LecturaDelDocumento {
  return ESTADOS_DEL_DOCUMENTO[estado]?.lectura ?? 'revisar';
}
