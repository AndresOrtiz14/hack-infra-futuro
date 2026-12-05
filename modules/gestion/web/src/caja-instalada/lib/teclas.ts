import type { DocumentoDeLaCaja, MedioDeLaCaja } from './cobro'

/**
 * LAS TECLAS RÁPIDAS DE LA CAJA (Danilo, 31-10-2026: "teclas de acceso
 * rápido"). El cajero tiene una mano en la pistola y la otra en el teclado:
 * todo lo de cada día se hace sin el mouse.
 *
 * Se eligieron teclas que el programa no usa: F5 recarga, F11 es pantalla
 * completa y F12 ya era Cobrar. Cada botón muestra su tecla, y la lista entera
 * está en "Teclas", abajo a la derecha.
 */
export const TECLAS = {
  vender: 'F1',
  cliente: 'F2',
  descuento: 'F3',
  enEspera: 'F4',
  reimprimir: 'F6',
  stock: 'F8',
  historial: 'F7',
  caja: 'F9',
  /**
   * Las promociones activas (17-11-2026). F10 es la que queda libre: el programa no tiene
   * menú en Windows, así que nadie más la usa.
   */
  promociones: 'F10',
  cobrar: 'F12',
  /** La pone el programa (`escritorio/principal.js`); en el navegador F11 es del navegador. */
  pantallaCompleta: 'F11',
} as const

/** Las pestañas de abajo, cada una con su tecla. */
export const PESTANA_DE_LA_TECLA: Record<string, string> = {
  [TECLAS.vender]: '/caja-instalada',
  [TECLAS.historial]: '/caja-instalada/historial',
  [TECLAS.stock]: '/caja-instalada/stock',
  [TECLAS.caja]: '/caja-instalada/caja',
}

/**
 * En el cuadro de cobrar, el medio y el documento con una letra. Andan
 * también con el foco en "Paga con", que solo acepta números.
 */
const MEDIO_DE_LA_LETRA: Record<string, MedioDeLaCaja> = { e: 'efectivo', d: 'debito', c: 'credito', f: 'fiado' }
const DOCUMENTO_DE_LA_LETRA: Record<string, DocumentoDeLaCaja> = { b: 'boleta', a: 'factura', i: 'ticket' }

export const LETRA_DEL_MEDIO: Record<MedioDeLaCaja, string> = { efectivo: 'E', debito: 'D', credito: 'C', fiado: 'F' }
export const LETRA_DEL_DOCUMENTO: Record<DocumentoDeLaCaja, string> = { boleta: 'B', factura: 'A', ticket: 'I' }

export type LoQueHaceLaLetra = { tipo: 'medio'; medio: MedioDeLaCaja } | { tipo: 'documento'; documento: DocumentoDeLaCaja } | null

/**
 * LOS DOCUMENTOS QUE OFRECE LA CAJA (H4 de la revisión del 03-12-2026).
 *
 * Con SII, boleta o factura. El comprobante interno con la tecla I era vender
 * sin boleta sin clave y sin rastro (el hallazgo D por otra puerta): en Vender
 * del sistema lo autoriza un administrador con su clave, y la caja no tiene
 * dónde pedirla. Con SII ya no se ofrece. Sin SII, el interno es lo único que
 * hay, como siempre.
 */
export function documentosDeLaCaja(emiteConSii: boolean): DocumentoDeLaCaja[] {
  return emiteConSii ? ['boleta', 'factura'] : ['ticket']
}

/**
 * El documento que se manda al cobrar: con SII nunca el interno (el SII se
 * encendió con el cuadro abierto en interno): sale boleta. Sin SII, el interno.
 */
export function documentoAlCobrar(elegido: DocumentoDeLaCaja, emiteConSii: boolean): DocumentoDeLaCaja {
  if (!emiteConSii) return 'ticket'
  return elegido === 'ticket' ? 'boleta' : elegido
}

/**
 * ¿Qué hace esta letra en el cuadro de cobrar? Nada si se está escribiendo
 * en un campo de texto (el buscador del cliente) o con Ctrl, Cmd o Alt
 * apretados, que son de copiar y pegar. Las letras del documento solo eligen
 * lo que la caja ofrece (`documentosDeLaCaja`): sin SII no hay qué elegir, y
 * con SII la I no hace nada.
 */
export function letraDelCobro(
  tecla: { key: string; ctrlKey: boolean; metaKey: boolean; altKey: boolean },
  escribiendoTexto: boolean,
  emiteConSii: boolean,
): LoQueHaceLaLetra {
  if (escribiendoTexto || tecla.ctrlKey || tecla.metaKey || tecla.altKey) return null
  const letra = tecla.key.toLowerCase()
  if (letra in MEDIO_DE_LA_LETRA) return { tipo: 'medio', medio: MEDIO_DE_LA_LETRA[letra] }
  const documento = DOCUMENTO_DE_LA_LETRA[letra]
  if (emiteConSii && documento !== undefined && documentosDeLaCaja(emiteConSii).includes(documento)) {
    return { tipo: 'documento', documento }
  }
  return null
}

/**
 * EN LA CUENTA, CON EL BUSCADOR VACÍO: las flechas recorren los renglones,
 * + y - cambian la cantidad del marcado y Supr lo quita. Con algo escrito,
 * esas teclas son del buscador (la flecha recorre la lista de abajo, Supr
 * borra una letra).
 */
export type LoQueHaceEnLaCuenta = 'arriba' | 'abajo' | 'uno-mas' | 'uno-menos' | 'quitar' | null

export function teclaEnLaCuenta(key: string, buscadorVacio: boolean): LoQueHaceEnLaCuenta {
  if (!buscadorVacio) return null
  if (key === 'Delete') return 'quitar'
  if (key === 'ArrowUp') return 'arriba'
  if (key === 'ArrowDown') return 'abajo'
  if (key === '+') return 'uno-mas'
  if (key === '-') return 'uno-menos'
  return null
}

/** El renglón que queda marcado al moverse con las flechas: no se sale de la lista. */
export function moverMarcado(ids: string[], marcado: string | null, hacia: 'arriba' | 'abajo'): string | null {
  if (ids.length === 0) return null
  const i = marcado === null ? -1 : ids.indexOf(marcado)
  if (i === -1) return ids[ids.length - 1]
  return ids[hacia === 'arriba' ? Math.max(i - 1, 0) : Math.min(i + 1, ids.length - 1)]
}

/** ¿Hay un cuadro abierto encima? Ahí las teclas de las pestañas no se mueven de pantalla. */
export function hayUnCuadroAbierto(documento: Pick<Document, 'querySelector'> = document): boolean {
  return documento.querySelector('[aria-modal="true"]') !== null
}

/** La lista que se ve al tocar "Teclas". */
export const LISTA_DE_TECLAS: Array<{ grupo: string; filas: Array<[string, string]> }> = [
  {
    grupo: 'Moverse',
    filas: [
      [TECLAS.vender, 'Vender'],
      [TECLAS.historial, 'Historial'],
      [TECLAS.stock, 'Stock'],
      [TECLAS.caja, 'Caja'],
    ],
  },
  {
    grupo: 'Vender',
    filas: [
      [TECLAS.cobrar, 'Cobrar'],
      [TECLAS.cliente, 'Elegir el cliente'],
      [TECLAS.descuento, 'Descuento a la línea marcada'],
      [TECLAS.enEspera, 'Dejar en espera o retomar'],
      [TECLAS.promociones, 'Promociones activas'],
      [TECLAS.reimprimir, 'Imprimir de nuevo la última'],
      ['↑ ↓', 'Moverse por la cuenta'],
      ['+ −', 'Uno más o uno menos'],
      ['Supr', 'Quitar la línea marcada'],
      ['3*', 'Antes del producto: lleva 3'],
    ],
  },
  {
    grupo: 'Cobrar',
    filas: [
      ['E D C F', 'Efectivo, débito, crédito o fiado'],
      ['B A', 'Boleta o factura'],
      ['Enter', 'Cobrar e imprimir'],
      ['Esc', 'Volver'],
    ],
  },
  {
    grupo: 'Stock',
    filas: [
      ['Enter', 'Sumar lo que llegó'],
      ['Esc', 'Buscar otro producto'],
    ],
  },
  {
    grupo: 'Pantalla completa',
    filas: [
      [TECLAS.pantallaCompleta, 'Entrar o salir'],
      ['Esc', 'Salir, si no hay nada abierto ni escrito'],
    ],
  },
]
