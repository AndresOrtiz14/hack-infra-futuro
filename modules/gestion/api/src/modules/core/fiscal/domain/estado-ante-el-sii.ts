/**
 * EN QUÉ VA LA BOLETA DE UNA VENTA, DICHO PARA EL COMERCIANTE.
 *
 * Antes la pantalla decía "emitida" igual si el documento ya estaba aceptado
 * por el SII, si seguía esperando en la cola o si llevaba un día trabado sin
 * salir: lo único que sabía la venta era que se cobró. Los atascos de verdad
 * (el sobre en duda, la boleta que pasó la hora legal sin enviarse, la que no
 * se pudo firmar) quedaban solo en el log del servidor.
 *
 * Son cinco respuestas y no los seis estados internos del documento, porque al
 * comerciante le sirve saber qué hacer, no por qué paso va:
 *
 * - `aceptada`   — el SII la recibió y la aceptó (también con reparos).
 * - `esperando`  — va en camino y dentro de los plazos: no hay nada que hacer.
 * - `trabada`    — pasó el plazo y no salió, o salió y nadie sabe si llegó.
 *                  Esto lo resolvemos nosotros: el comerciante nos avisa.
 * - `sin_boleta` — la venta se cobró pero su documento nunca se armó (casi
 *                  siempre, porque se acabaron los folios).
 * - `rechazada`  — el SII la rechazó. Su arreglo es otro camino y no vive acá;
 *                  lo que sí va es el motivo que dio el SII.
 *
 * Es una regla pura, sin base ni reloj propio: la consulta trae las filas y el
 * instante, y esto decide. Así se prueba cada borde sin Postgres.
 */
export type EstadoAnteElSii = 'aceptada' | 'esperando' | 'trabada' | 'sin_boleta' | 'rechazada';

/** La hora legal de la boleta (Res. Ex. SII N° 74/2020): timbrada hace más que esto sin salir, está trabada. */
export const MINUTOS_PARA_SALIR = 60;
/**
 * Un sobre que quedó a medio mandar (`enviando`) más que esto es un envío en
 * duda: el mismo plazo que usa el armador de sobres (`FISCAL_SOBRE_GRACIA_MIN`).
 */
export const MINUTOS_DE_GRACIA_DEL_SOBRE = 15;
/** Un sobre mandado sin veredicto pasado esto ya no es "el SII está lento" (el mismo plazo que `/salud/fiscal`). */
export const HORAS_PARA_EL_VEREDICTO = 48;

/** Lo que la consulta sabe del documento de la venta, si lo tiene. */
export interface DocumentoDeLaVenta {
  /** El estado interno del DTE: pendiente, timbrado, enviado, aceptado, aceptado_con_reparos, rechazado. */
  estado: string;
  timbradoEn: Date | null;
  /** El sobre en que viaja, si ya salió en uno. */
  sobre: { estado: string; enviadoEn: Date } | null;
  /** Lo que dijo el SII al rechazarlo, si lo rechazó y dio motivo. */
  motivoRechazo?: string | null;
}

/** Lo que la consulta sabe del intento de armar el documento, cuando la venta todavía no tiene uno. */
export interface IntentoDeEmision {
  /** El sistema se rindió (o una persona lo apartó): ya no lo vuelve a intentar solo. */
  detenido: boolean;
  /** Falló al menos una vez. Sin esto es una venta recién hecha cuyo documento todavía no se arma. */
  conError: boolean;
}

export interface LecturaDelEstado {
  estado: EstadoAnteElSii;
  /**
   * Si la venta sin boleta se puede emitir con el botón: el sistema dejó de
   * intentarlo solo. Mientras sigue intentando es `false`, y no hace falta
   * apretar nada: sale sola apenas haya folios.
   */
  sePuedeEmitir: boolean;
  /** Solo en la rechazada: lo que dijo el SII. Sin esto no hay qué corregir. */
  motivo?: string | null;
}

function minutosDesde(fecha: Date, ahora: Date): number {
  return (ahora.getTime() - fecha.getTime()) / 60_000;
}

/**
 * El estado de una venta ante el SII. `null` cuando no aplica: la venta no
 * tiene documento ni intento pendiente (el comprobante interno, el negocio que
 * no emite, las ventas de antes de encender la emisión).
 */
export function estadoAnteElSii(
  documento: DocumentoDeLaVenta | null,
  intento: IntentoDeEmision | null,
  ahora: Date,
): LecturaDelEstado | null {
  if (documento === null) {
    if (intento === null) return null;
    if (intento.detenido) return { estado: 'sin_boleta', sePuedeEmitir: true };
    return { estado: intento.conError ? 'sin_boleta' : 'esperando', sePuedeEmitir: false };
  }

  const lectura = (estado: EstadoAnteElSii): LecturaDelEstado => ({ estado, sePuedeEmitir: false });
  switch (documento.estado) {
    case 'aceptado':
    case 'aceptado_con_reparos':
      return lectura('aceptada');
    case 'rechazado':
      return { estado: 'rechazada', sePuedeEmitir: false, motivo: documento.motivoRechazo ?? null };
    case 'enviado': {
      const enviadoEn = documento.sobre?.enviadoEn ?? null;
      const tarde = enviadoEn !== null && minutosDesde(enviadoEn, ahora) > HORAS_PARA_EL_VEREDICTO * 60;
      return lectura(tarde ? 'trabada' : 'esperando');
    }
    default: {
      // Timbrado (o pendiente): todavía no salió. Si ya va en un sobre que se
      // quedó a medio mandar, es un envío en duda; si no va en ninguno, la hora
      // legal corre desde que se timbró.
      if (documento.sobre !== null && documento.sobre.estado === 'enviando') {
        const enDuda = minutosDesde(documento.sobre.enviadoEn, ahora) > MINUTOS_DE_GRACIA_DEL_SOBRE;
        return lectura(enDuda ? 'trabada' : 'esperando');
      }
      // Sin fecha de timbre (filas de antes de que existiera) se toma como vieja.
      const tarde = documento.timbradoEn === null || minutosDesde(documento.timbradoEn, ahora) > MINUTOS_PARA_SALIR;
      return lectura(tarde ? 'trabada' : 'esperando');
    }
  }
}
