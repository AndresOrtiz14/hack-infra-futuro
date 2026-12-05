import type { EstadoDeLasBoletas } from '../api/boletas'
import { esVentaVigente, etiquetaEstado, tonoEstado } from './estado-venta'
import { CORREO_DE_SOPORTE } from './soporte'

/**
 * EN QUÉ VA LA BOLETA DE CADA VENTA, DICHO PARA EL COMERCIANTE.
 *
 * Mis ventas decía "emitida" igual si la boleta ya estaba aceptada por el SII,
 * si seguía en la cola o si llevaba un día trabada: lo único que sabía la
 * pantalla era que la venta se cobró. Ahora el servidor dice en qué va
 * (`estadoSii`), y esto lo pone en palabras del mostrador.
 *
 * Un servidor anterior no manda `estadoSii`: ahí se dice lo de siempre.
 */
export type EstadoSii = 'aceptada' | 'esperando' | 'trabada' | 'sin_boleta' | 'rechazada'

type Tono = 'green' | 'red' | 'gray' | 'amber'

const DICHO: Record<EstadoSii, { texto: string; tono: Tono }> = {
  aceptada: { texto: 'aceptada por el SII', tono: 'green' },
  esperando: { texto: 'esperando al SII', tono: 'gray' },
  // La pastilla es corta y no lleva el correo: qué hacer (escribirnos) lo dice
  // el detalle de la venta, con la dirección.
  trabada: { texto: 'trabada', tono: 'red' },
  sin_boleta: { texto: 'sin boleta', tono: 'amber' },
  // "No aceptada" y no "rechazada": es lo que el comerciante entiende, y lo
  // que dice el filtro y el aviso (punto 2, 18-10).
  rechazada: { texto: 'no aceptada por el SII', tono: 'red' },
}

interface VentaConEstado {
  estado: string
  estadoSii?: EstadoSii | null
  boletaSePuedeEmitir?: boolean
}

/** La etiqueta de la venta en la lista y en su detalle. */
export function estadoDeLaVenta(venta: VentaConEstado): { texto: string; tono: Tono } {
  // La venta que el SII rechazó ya no es vigente, pero tampoco es un error del
  // sistema: se dice igual que en el filtro, y en su detalle va qué hacer.
  if (venta.estado === 'rechazada') return DICHO.rechazada
  // Solo en las vigentes: la anulada y el borrador se dicen como siempre.
  if (venta.estadoSii && esVentaVigente(venta.estado) && venta.estadoSii in DICHO) {
    return DICHO[venta.estadoSii]
  }
  return { texto: etiquetaEstado(venta.estado), tono: tonoEstado(venta.estado) }
}

export interface QueHacerConLaBoleta {
  /** Lo que se le explica en el detalle de la venta. */
  texto: string
  /** Mostrar el botón "Emitir la boleta ahora". */
  conBoton: boolean
}

/**
 * LO QUE SE LE DICE EN EL DETALLE DE UNA VENTA CON PROBLEMAS, y si va el botón.
 *
 * El botón es solo para el administrador y solo cuando el sistema dejó de
 * intentarlo solo: mientras sigue intentando, sale sola apenas haya folios y
 * apretar no adelanta nada. `null` cuando no hay nada que explicar.
 */
export function queHacerConLaBoleta(venta: VentaConEstado, esAdmin: boolean): QueHacerConLaBoleta | null {
  if (!esVentaVigente(venta.estado)) return null
  if (venta.estadoSii === 'trabada') {
    return {
      texto: `Esta boleta no ha llegado al SII y ya pasó su plazo. Eso lo arreglamos nosotros: escríbenos a ${CORREO_DE_SOPORTE} y lo revisamos contigo.`,
      conBoton: false,
    }
  }
  if (venta.estadoSii !== 'sin_boleta') return null
  if (!venta.boletaSePuedeEmitir) {
    return {
      texto:
        'La venta se cobró, pero su boleta todavía no se arma. El sistema lo sigue intentando solo: si se acabaron los folios, apenas los cargues sale sola.',
      conBoton: false,
    }
  }
  return esAdmin
    ? {
        texto:
          'La venta se cobró, pero quedó sin su boleta (casi siempre porque se acabaron los folios). Cuando tengas folios cargados, emítela acá.',
        conBoton: true,
      }
    : {
        texto: 'La venta se cobró, pero quedó sin su boleta. Avísale al administrador para que la emita.',
        conBoton: false,
      }
}

/** "1 venta quedó" / "3 ventas quedaron". */
function ventas(n: number): string {
  return n === 1 ? '1 venta quedó' : `${n} ventas quedaron`
}

/** "1 boleta no ha" / "2 boletas no han". */
function boletas(n: number): string {
  return n === 1 ? '1 boleta no ha' : `${n} boletas no han`
}

/**
 * LA LÍNEA CORTA DEL RESUMEN cuando algo no salió: lo más urgente primero.
 * `null` si está todo bien (o si no se sabe). Es la que ve el cajero; el
 * administrador ve en su lugar el aviso con el botón y el correo.
 */
export function lineaDeLasBoletas(estado: EstadoDeLasBoletas | null | undefined): string | null {
  if (!estado) return null
  if (estado.sinBoleta > 0) return `${ventas(estado.sinBoleta)} sin boleta`
  if (estado.trabadas > 0) return `${boletas(estado.trabadas)} llegado al SII`
  return null
}

export interface AvisoDeLasBoletas {
  titulo: string
  /** Un párrafo por problema, en el orden en que se atienden. */
  parrafos: string[]
  /** Cuántas se pueden emitir con el botón ("Emitir las 3 ventas sin boleta"). 0 = sin botón. */
  emitibles: number
  textoDelBoton: string
}

/**
 * EL AVISO DEL RESUMEN PARA EL ADMINISTRADOR: qué pasó, qué hace él y qué
 * hacemos nosotros. `null` si no hay nada trabado.
 */
export function avisoDeLasBoletas(estado: EstadoDeLasBoletas | null | undefined): AvisoDeLasBoletas | null {
  if (!estado || (estado.sinBoleta === 0 && estado.trabadas === 0)) return null
  const parrafos: string[] = []
  if (estado.sinBoleta > 0) {
    parrafos.push(
      `${ventas(estado.sinBoleta)} sin boleta: se cobraron, pero su documento no se armó, casi siempre porque se acabaron los folios.`,
    )
    const solas = estado.sinBoleta - estado.paraEmitir
    if (estado.paraEmitir > 0) {
      parrafos.push('Con los folios cargados, emítelas con el botón: no se pierden.')
    }
    if (solas > 0) {
      parrafos.push(
        solas === 1
          ? 'Una todavía la está intentando el sistema solo: sale apenas haya folios.'
          : `${solas} todavía las está intentando el sistema solo: salen apenas haya folios.`,
      )
    }
  }
  if (estado.trabadas > 0) {
    parrafos.push(
      `${boletas(estado.trabadas)} llegado al SII y ya pasaron su plazo. Eso lo arreglamos nosotros: escríbenos a ${CORREO_DE_SOPORTE}.`,
    )
  }
  return {
    titulo: 'Hay boletas que no llegaron al SII',
    parrafos,
    emitibles: estado.paraEmitir,
    textoDelBoton:
      estado.paraEmitir === 1 ? 'Emitir la venta sin boleta' : `Emitir las ${estado.paraEmitir} ventas sin boleta`,
  }
}
