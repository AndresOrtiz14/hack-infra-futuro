import type { LoQueQuedo } from '../api/informes'
import { clp } from './format'

/**
 * LAS PALABRAS DE "LO QUE QUEDÓ" (19-10-2026). La cuenta la hace el servidor;
 * acá se dice en castellano y sin que haya que leerlo dos veces.
 */
export interface LoQueQuedoEnPalabras {
  /** "Te quedaron" o "Perdiste". */
  titulo: string
  /** El monto siempre en positivo: el título ya dice si se ganó o se perdió. */
  monto: number
  gano: boolean
  /** La cuenta en una línea: ventas, menos mercadería, menos gastos. */
  cuenta: Array<{ texto: string; monto: number }>
  /** Si hay productos vendidos sin costo, qué hacer. `null` si no hay. */
  avisoSinCosto: string | null
  /** Si se anotó mercadería en Gastos, por qué no se resta y dónde va. `null` si no hay. */
  avisoMercaderia: string | null
}

export function loQueQuedoEnPalabras(r: LoQueQuedo): LoQueQuedoEnPalabras {
  const gano = r.loQueQuedo >= 0
  return {
    titulo: gano ? 'Te quedaron' : 'Perdiste',
    monto: Math.abs(r.loQueQuedo),
    gano,
    // CADA PARTE QUE EL SERVIDOR RESTA O SUMA, DICHA (28-11-2026). Las líneas
    // nuevas salen solo si traen algo: un negocio sin merma ni recargas ve la
    // cuenta de siempre, y un servidor de antes no las manda.
    cuenta: [
      { texto: 'Ventas sin IVA', monto: r.ventasNetas },
      ...siHay('Más la comisión de las recargas y pagos de cuentas', r.comisionDeServicios),
      { texto: 'Menos lo que te costó la mercadería', monto: -r.costoDeLoVendido },
      ...siHay('Menos la merma, al costo', -(r.merma ?? 0)),
      ...siHay('Menos lo que faltó al contar el stock, al costo', -(r.faltoAlContar ?? 0)),
      // El servidor resta los gastos sin el IVA de su factura desde el
      // 24-10-2026 (ese IVA se recupera). Decía "con IVA si tenían factura".
      { texto: 'Menos los gastos, sin el IVA de sus facturas', monto: -r.gastos },
    ],
    avisoSinCosto:
      r.productosSinCosto > 0
        ? `${r.productosSinCosto === 1 ? '1 producto vendido no tiene' : `${r.productosSinCosto} productos vendidos no tienen`} costo, así que en verdad te quedó menos. Ponle el costo en Productos.`
        : null,
    avisoMercaderia:
      (r.gastosDeMercaderia ?? 0) > 0
        ? `La mercadería que anotaste en Gastos (${clp(r.gastosDeMercaderia ?? 0)}) no se resta aparte: ya está en lo que te costó lo vendido. Anótala en Compras, así entra al stock con su costo.`
        : null,
  }
}

/** Una línea de la cuenta solo si trae plata. */
function siHay(texto: string, monto: number | undefined): Array<{ texto: string; monto: number }> {
  return monto !== undefined && monto !== 0 ? [{ texto, monto }] : []
}

/** El primer día del mes de hoy, 'AAAA-MM-DD' en la hora de acá. */
export function primerDiaDelMes(hoy: Date = new Date()): string {
  return `${hoy.getFullYear()}-${String(hoy.getMonth() + 1).padStart(2, '0')}-01`
}
