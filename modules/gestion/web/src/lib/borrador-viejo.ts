import { clp, fechaCompacta } from './format'
import { nombreDelDocumento } from './estado-venta'

/**
 * DESDE CUÁNTO UN BORRADOR ES "VIEJO". Un día: el de anoche que se emite en la
 * mañana sigue siendo de la misma jornada y preguntar sería un trámite de más.
 */
export const UN_DIA_MS = 24 * 60 * 60 * 1000

/**
 * ANTES DE EMITIR UN BORRADOR DE OTRO DÍA, SE PREGUNTA.
 *
 * "Emitir ahora" emitía sin aviso un borrador de hace dos meses. El servidor lo
 * emite con la fecha de HOY (no con la del borrador), así que la venta de
 * septiembre aparece en las ventas y en el libro de este mes, y si es una
 * factura, el cliente la recibe con una fecha que no es la de la compra. Puede
 * ser justo lo que se quiere, pero tiene que ser a sabiendas: se dice la fecha
 * del borrador, el monto y con qué fecha va a salir.
 *
 * `null` si el borrador es reciente y se emite sin preguntar, como siempre.
 */
export function preguntaAntesDeEmitir(
  venta: { fecha: string; tipoDocumento: string; totales: { total: number } },
  ahora: Date = new Date(),
): { titulo: string; texto: string; boton: string } | null {
  const creado = new Date(venta.fecha).getTime()
  if (Number.isNaN(creado) || ahora.getTime() - creado <= UN_DIA_MS) return null
  // Con su artículo: "la boleta", "la factura", pero "el comprobante interno".
  const documento = `${venta.tipoDocumento === 'ticket' ? 'el' : 'la'} ${nombreDelDocumento(venta.tipoDocumento).toLowerCase()}`
  const delBorrador = fechaCompacta(venta.fecha, ahora)
  const deHoy = fechaCompacta(ahora.toISOString(), ahora)
  // A la factura se le agrega lo que más pesa: la recibe otro, con esa fecha.
  const extra =
    venta.tipoDocumento === 'factura' ? ' Tu cliente la recibe con esa fecha, no con la de la compra.' : ''
  return {
    titulo: '¿Emitirlo con fecha de hoy?',
    texto:
      `Este borrador es del ${delBorrador} y es por ${clp(venta.totales.total)}. ` +
      `Si lo emites ahora, ${documento} sale con fecha de hoy, ${deHoy}, ` +
      `y cuenta en las ventas de hoy.${extra}`,
    boton: 'Sí, emitir con fecha de hoy',
  }
}
