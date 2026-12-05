/**
 * APAGAR "BOLETAS Y FACTURAS" PIDE ESCRIBIRLO (29-11-2026).
 *
 * Con un clic de más en Módulos, todas las ventas quedaban sin boleta ni
 * factura electrónica, y nadie se enteraba hasta que llegaba la multa. Ahora,
 * al guardar con la emisión apagada, se pide escribir una palabra. El cambio
 * queda en la bitácora como siempre.
 */

/** La palabra que hay que escribir para apagar la emisión. */
export const PALABRA_PARA_APAGAR_LA_EMISION = 'APAGAR'

/** `true` si lo que se va a guardar apaga la emisión, que estaba encendida. */
export function apagaLaEmision(guardados: ReadonlySet<string>, activos: ReadonlySet<string>): boolean {
  return guardados.has('fiscal') && !activos.has('fiscal')
}

/** Lo que dice el cuadro, para que se entienda qué se pierde. */
export const PREGUNTA_PARA_APAGAR_LA_EMISION = {
  titulo: 'Apagar Boletas y facturas',
  texto:
    'Si la apagas, desde ahora ninguna venta sale con boleta ni factura electrónica ante el SII. ' +
    'Vender sin boleta puede costarte una multa.\n\n' +
    `Si es lo que quieres, escribe ${PALABRA_PARA_APAGAR_LA_EMISION} para seguir.`,
  boton: 'Sí, apagar',
  peligro: true,
  volverEsLoSeguro: true,
  escribir: PALABRA_PARA_APAGAR_LA_EMISION,
} as const
