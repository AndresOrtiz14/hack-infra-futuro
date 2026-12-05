import type { DteDeLaVenta } from '../api/dte'
import type { EstadoGuiaElectronica } from '../api/guias'

/**
 * LO QUE LA PANTALLA DICE DE LA GUÍA ELECTRÓNICA (24-10-2026).
 *
 * La guía de despacho va al SII cuando el negocio emite y tiene folios de guía
 * cargados. Si no, sale la interna de siempre: el stock baja igual y la
 * mercadería sale igual. Esto es lo que se le dice al dueño en cada caso, en
 * sus palabras y con el camino para arreglarlo.
 */

export interface AvisoDeGuias {
  titulo: string
  texto: string
  /** A dónde ir para arreglarlo. */
  enlace: { a: string; texto: string } | null
}

/** El aviso de arriba de Despachos y Traspasos, o `null` si no hay nada que decir. */
export function avisoDeGuias(estado: EstadoGuiaElectronica | null): AvisoDeGuias | null {
  // Servidor de antes, o las guías ya salen electrónicas: nada que avisar.
  if (estado === null || estado.electronica) return null
  if (estado.motivo === 'sin_folios') {
    return {
      titulo: 'Tus guías salen internas, no van al SII',
      texto:
        'Para que la guía de despacho vaya al SII necesitas folios de guía de despacho. ' +
        'Pídelos en el SII y cárgalos en Configuración, en la pestaña SII. Mientras tanto la guía sale interna, como hasta ahora.',
      enlace: { a: '/configuracion#sii', texto: 'Ir a pedir folios' },
    }
  }
  // Sin la emisión encendida no se emite nada al SII: el negocio lo sabe, no
  // hace falta un aviso en cada despacho.
  return null
}

/**
 * LO QUE SE DICE AL GUARDAR UNA GUÍA (revisión del 28-11-2026, #59). Decía
 * siempre "todavía no se manda al SII", también al negocio que tiene folios de
 * guía, cuya guía sí sale electrónica al guardarla. `pronombre` es el de la
 * palabra del rubro ("guardarla" la guía, "guardarlo" el reparto).
 */
export function alGuardarLaGuia(estado: EstadoGuiaElectronica | null, pronombre: string): string {
  const queda = `Al guardar${pronombre} queda con su número y se descuenta del stock lo que sale.`
  if (estado?.electronica === true) {
    return `${queda} Además se manda al SII como guía electrónica, si el cliente tiene RUT y razón social y todo lleva precio; si no, queda interna.`
  }
  return `${queda} Es un documento interno: no se manda al SII.`
}

/** Por qué una guía puntual salió interna, cuando el negocio sí tiene guías electrónicas. */
export const POR_QUE_SALIO_INTERNA =
  'Salió antes de que tuvieras folios de guía, o al cliente le faltaba el RUT o la razón social, o algún producto no tenía precio.'

/** Lo mismo en un traspaso: el único motivo es que salió antes de tener folios de guía. */
export const POR_QUE_EL_TRASPASO_SALIO_INTERNO = 'Se envió antes de que tuvieras folios de guía de despacho.'

/** Una línea que dice cómo va la guía electrónica ante el SII. */
export function estadoAnteElSii(dte: DteDeLaVenta): { texto: string; tono: 'green' | 'gray' | 'red' } {
  const numero = dte.folio != null ? ` N° ${dte.folio}` : ''
  if (dte.estado === 'aceptado' || dte.estado === 'aceptado_con_reparos') {
    return { texto: `Guía electrónica${numero}, aceptada por el SII`, tono: 'green' }
  }
  if (dte.estado === 'rechazado') {
    const motivo = (dte.motivoRechazo ?? '').trim()
    return { texto: `El SII no aceptó la guía${numero}${motivo ? `: ${motivo}` : ''}`, tono: 'red' }
  }
  return { texto: `Guía electrónica${numero}, esperando la respuesta del SII`, tono: 'gray' }
}

const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre']

/**
 * EL MES DEL LIBRO DE GUÍAS. El libro es por mes, y el informe elige un rango
 * de días: va el mes en que empieza el rango, y la pantalla lo dice.
 */
export function mesDelLibro(desde: string): { periodo: string; nombre: string } | null {
  const coincide = /^(\d{4})-(\d{2})/.exec(desde)
  if (!coincide) return null
  const mes = Number(coincide[2])
  if (mes < 1 || mes > 12) return null
  return { periodo: `${coincide[1]}-${coincide[2]}`, nombre: `${MESES[mes - 1]} de ${coincide[1]}` }
}

/** El número de la notificación del SII, o `undefined` si se deja vacío; `null` si no es un número. */
export function folioDeLaNotificacion(texto: string): number | undefined | null {
  const limpio = texto.trim()
  if (limpio === '') return undefined
  return /^\d+$/.test(limpio) && Number(limpio) > 0 ? Number(limpio) : null
}
