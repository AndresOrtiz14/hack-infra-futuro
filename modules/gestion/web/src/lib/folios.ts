/**
 * QUÉ FOLIOS TIENE QUE PEDIR ESTE NEGOCIO.
 *
 * Los folios del SII no son uno solo: se piden POR DOCUMENTO. La boleta tiene
 * los suyos, la factura los suyos, la nota de crédito los suyos. Son archivos
 * distintos, se piden por separado y se cargan por separado.
 *
 * Eso no se sabe hasta que se cae. El comerciante pide folios de boleta, carga
 * su archivo, ve que funciona, y sigue vendiendo tranquilo hasta el día que un
 * cliente le pide factura: ahí descubre que no puede emitirla, con el cliente
 * esperando en el mostrador. Lo mismo con la nota de crédito el día que alguien
 * viene a devolver algo.
 *
 * Esta lista existe para que ese día no llegue. Dice qué documentos va a
 * necesitar según lo que hace, y en qué orden conviene pedirlos.
 */

/**
 * Cuánto le va a hacer falta.
 *
 * `siempre`: sin esto no puede trabajar, y se nota el primer día.
 * `probable`: se lo van a pedir tarde o temprano; mejor tenerlo antes.
 * `quizas`: depende de qué venda, y muchos negocios no lo usan nunca.
 */
export type Necesidad = 'siempre' | 'probable' | 'quizas'

export interface FolioQueNecesita {
  codigo: number
  nombre: string
  necesidad: Necesidad
  /** En qué momento del día a día se usa. Sin esto, la lista son siete siglas. */
  porQue: string
}

/** Lo que el negocio tiene encendido y cambia qué documentos va a emitir. */
export interface QueHaceElNegocio {
  /** Despacha mercadería antes de cobrarla (reparto, pedidos a domicilio). */
  usaRemitos?: boolean
}

export function foliosQueNecesita(negocio: QueHaceElNegocio = {}): FolioQueNecesita[] {
  const lista: FolioQueNecesita[] = [
    {
      codigo: 39,
      nombre: 'Boleta electrónica',
      necesidad: 'siempre',
      porQue: 'Lo que le entregas a cualquiera que te compra en el mostrador.',
    },
    {
      codigo: 61,
      nombre: 'Nota de crédito',
      necesidad: 'siempre',
      // Se piensa como algo excepcional y no lo es: es la única forma de
      // deshacer un documento ya emitido, y siempre pasa un sábado.
      porQue: 'La única forma de anular una venta o recibir una devolución. Pídela ahora, no cuando la necesites.',
    },
    {
      codigo: 33,
      nombre: 'Factura electrónica',
      necesidad: 'probable',
      porQue: 'Te la va a pedir el que compra a nombre de su empresa, con RUT.',
    },
  ]

  if (negocio.usaRemitos) {
    lista.push({
      codigo: 52,
      nombre: 'Guía de despacho',
      necesidad: 'probable',
      porQue: 'Acompaña la mercadería cuando sale antes de que emitas el documento.',
    })
  }

  lista.push(
    {
      codigo: 41,
      nombre: 'Boleta exenta',
      necesidad: 'quizas',
      porQue: 'Solo si vendes productos que no pagan IVA.',
    },
    {
      codigo: 34,
      nombre: 'Factura exenta',
      necesidad: 'quizas',
      porQue: 'Lo mismo, cuando quien compra es una empresa.',
    },
    {
      codigo: 56,
      nombre: 'Nota de débito',
      necesidad: 'quizas',
      porQue: 'Poco común: sirve para cobrar de más sobre algo ya facturado.',
    },
  )

  return lista
}

/** Los que no puede dejar para después y todavía no tiene. */
export function faltanLosImprescindibles(
  necesita: FolioQueNecesita[],
  disponiblesPorTipo: Map<number, number>,
): FolioQueNecesita[] {
  return necesita.filter((f) => f.necesidad === 'siempre' && (disponiblesPorTipo.get(f.codigo) ?? 0) === 0)
}
