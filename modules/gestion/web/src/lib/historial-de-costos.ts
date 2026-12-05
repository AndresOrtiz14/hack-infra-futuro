import { clp, fecha, fechaHora } from './format'

/** La compra que movió el costo, si se sabe (`GET /productos/:id/costos`). */
export interface CompraDelCambioDeCosto {
  id: string
  numero: string | null
  tipoDocumento: string
  /** 'YYYY-MM-DD'. */
  fecha: string
  proveedor: string | null
}

export interface CambioDeCosto {
  /** ISO. */
  fecha: string
  antes: number | null
  despues: number
  origen: string
  compra: CompraDelCambioDeCosto | null
}

/** Cómo se lee un cambio de costo en la ficha: cuándo, de cuánto a cuánto y por qué. */
export interface LecturaDelCambioDeCosto {
  cuando: string
  deCuanto: string
  porQue: string
}

/** "factura N° F-7788", "boleta N° 120", "compra sin documento". */
function papel(compra: CompraDelCambioDeCosto): string {
  const numero = compra.numero !== null && compra.numero.trim() !== '' ? ` N° ${compra.numero}` : ''
  switch (compra.tipoDocumento) {
    case 'boleta':
      return `boleta${numero}`
    case 'sin_documento':
      return 'compra sin documento'
    case 'nota_credito':
      return `nota de crédito${numero}`
    default:
      return `factura${numero}`
  }
}

/** "la factura N° F-7788 de Distribuidora Martes, del 24-11-2026". */
function deLaCompra(compra: CompraDelCambioDeCosto): string {
  const deQuien = compra.proveedor !== null ? ` de ${compra.proveedor}` : ''
  const delDia = compra.fecha !== '' ? `, del ${fecha(compra.fecha)}` : ''
  return `${papel(compra)}${deQuien}${delDia}`
}

/**
 * DE DÓNDE SALIÓ EL COSTO (revisión del 28-11-2026, #115). El historial se
 * guardaba y nadie lo podía ver: el dueño que encontraba $850 donde había
 * puesto $800 no sabía que "subió por la factura del martes".
 */
export function lecturaDelCambioDeCosto(cambio: CambioDeCosto): LecturaDelCambioDeCosto {
  const deCuanto = cambio.antes === null ? `Quedó en ${clp(cambio.despues)}` : `De ${clp(cambio.antes)} a ${clp(cambio.despues)}`
  const compra = cambio.compra
  const porQue = (() => {
    switch (cambio.origen) {
      case 'compra':
        return compra !== null ? `Por la ${deLaCompra(compra)}` : 'Por una compra'
      case 'nota_credito':
        return compra !== null ? `Por la ${deLaCompra(compra)}` : 'Por una nota de crédito del proveedor'
      case 'anulacion':
        return compra !== null ? `Se anuló la ${deLaCompra(compra)}` : 'Se anuló la compra que lo había cambiado'
      case 'importacion':
        return 'Por la planilla de productos'
      case 'receta':
        return 'Lo calculó la receta'
      case 'juntar':
        return 'Al juntar otra ficha con esta'
      default:
        return 'Lo cambiaron a mano'
    }
  })()
  return { cuando: fechaHora(cambio.fecha), deCuanto, porQue }
}
