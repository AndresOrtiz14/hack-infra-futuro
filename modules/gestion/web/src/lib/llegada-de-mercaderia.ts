import { nuevaClaveDeIntento } from '../api/clave-de-intento'
import type { RespuestaDelMovimiento } from '../api/inventario'

/**
 * ANOTAR QUE LLEGÓ MERCADERÍA, SIN SUMARLA DOS VECES.
 *
 * Lo que pasaba (revisión del front, 15-09-2026): el servidor contestaba la
 * palabra `registrado` como texto, la pantalla esperaba JSON y una llegada que
 * YA había sumado se mostraba como error. La ficha de producto nuevo lo tomaba
 * como "la ficha todavía no abrió" y volvía a mandar la entrada, hasta seis
 * veces y sin clave: 20 quedaba en 120. En la pantalla Stock la ventana quedaba
 * abierta, la persona apretaba de nuevo y sumaba otra vez, y la fecha de
 * vencimiento, que se manda después de la entrada, no llegaba nunca.
 *
 * Las dos reglas que lo arreglan viven acá para poder probarlas sin pantalla:
 * cada llegada lleva UNA clave que se repite tal cual en cada reintento (el
 * servidor reconoce la misma llegada y contesta `ya-estaba` en vez de sumar), y
 * la fecha se manda una sola vez por llegada.
 */

/** Lo que estas funciones necesitan del inventario: `inventarioApi` lo cumple. */
export interface InventarioParaLlegadas {
  entrada: (
    productoId: string,
    cantidad: number,
    motivo: string,
    enBultos?: boolean,
    claveIdempotencia?: string,
    presentacionId?: string,
  ) => Promise<RespuestaDelMovimiento | string | undefined>
  fijarMinimo: (productoId: string, stockMinimo: number) => Promise<unknown>
  anotarVencimiento: (productoId: string, cantidad: number, fecha: string) => Promise<unknown>
}

/** El servidor reconoció la clave: esa llegada ya estaba anotada y no se volvió a sumar. */
export function respuestaYaEstaba(respuesta: unknown): boolean {
  return (
    typeof respuesta === 'object' &&
    respuesta !== null &&
    (respuesta as RespuestaDelMovimiento).resultado === 'ya-estaba'
  )
}

export interface StockDelProductoNuevo {
  /** "Stock que llegó". `null`, vacío o cero: no se anota ninguna entrada. */
  stock: number | null
  /** "Avisar cuando queden". `null`: no se toca el mínimo. */
  minimo: number | null
}

export interface OpcionesDeReintento {
  /** La identidad de ESTA carga. Si no viene, se genera una. */
  clave?: string
  /** Cuántas vueltas como máximo. */
  intentos?: number
  /** La pausa entre vueltas. Los tests la cambian por una que no espera. */
  esperar?: (ms: number) => Promise<void>
}

const esperarDeVerdad = (ms: number) => new Promise<void>((listo) => setTimeout(listo, ms))

/**
 * El stock y el mínimo de un producto recién creado.
 *
 * El backend le abre la ficha de stock al crear el producto, y si esa apertura
 * se atrasa la entrada contesta que no hay ficha: por eso hay unas vueltas de
 * reintento. Lo que cambió es que ahora TODAS las vueltas mandan la misma
 * clave, así que si una entrada sí había quedado y lo que falló fue la
 * respuesta, la vuelta siguiente no suma de nuevo. Y lo que ya salió bien no se
 * vuelve a mandar.
 *
 * Devuelve qué quedó sin hacer, para decirle a la persona que lo cargue desde
 * Stock.
 */
export async function cargarStockDelProductoNuevo(
  inventario: InventarioParaLlegadas,
  productoId: string,
  { stock, minimo }: StockDelProductoNuevo,
  { clave = nuevaClaveDeIntento('stock-inicial'), intentos = 6, esperar = esperarDeVerdad }: OpcionesDeReintento = {},
): Promise<{ faltaEntrada: boolean; faltaMinimo: boolean }> {
  let faltaEntrada = stock !== null && Number.isFinite(stock) && stock > 0
  let faltaMinimo = minimo !== null && Number.isFinite(minimo)
  for (let vuelta = 0; vuelta < intentos && (faltaEntrada || faltaMinimo); vuelta++) {
    if (vuelta > 0) await esperar(400)
    if (faltaEntrada) {
      try {
        await inventario.entrada(productoId, stock as number, 'inicial', false, clave)
        faltaEntrada = false
      } catch {
        /* la ficha todavía no abrió o se cortó: la próxima vuelta va con la MISMA clave */
      }
    }
    if (faltaMinimo) {
      try {
        // Fijar el mínimo pone un número, no suma: repetirlo no cambia nada.
        await inventario.fijarMinimo(productoId, minimo as number)
        faltaMinimo = false
      } catch {
        /* idem */
      }
    }
  }
  return { faltaEntrada, faltaMinimo }
}

/** Una llegada anotada desde el botón "Llegó" de la pantalla Stock. */
export interface Llegada {
  productoId: string
  /** Lo que escribió la persona: en bultos si `enBultos`, en unidades si no. */
  cantidad: number
  enBultos: boolean
  /** En qué presentación viene (la caja de 24). Ausente: la de compra de siempre. */
  presentacionId?: string
  /** Las unidades de venta que entraron: es lo que vence, no los sacos. */
  unidadesQueVencen: number
  /** 'YYYY-MM-DD', o '' si no anotó fecha. */
  vence: string
  /** La clave de ESTA llegada: se genera al abrir la ventana y se repite en cada reintento. */
  clave: string
}

/**
 * Lo que ya quedó hecho de una llegada, entre un intento y el siguiente.
 *
 * La pantalla lo guarda mientras la ventana siga abierta. Sirve para que un
 * reintento después de que falló la fecha no anote la fecha dos veces.
 */
export interface AvanceDeLaLlegada {
  vencimientoAnotado: boolean
}

/**
 * Anota la llegada y, si la trae, la fecha de vencimiento.
 *
 * El orden importa: primero la entrada y después la fecha. Si la fecha falla,
 * la persona vuelve a apretar; la entrada viaja con la misma clave, el servidor
 * contesta que ya estaba y no suma, y recién ahí se anota la fecha.
 */
export async function anotarLlegada(
  inventario: InventarioParaLlegadas,
  llegada: Llegada,
  avance: AvanceDeLaLlegada,
): Promise<{ yaEstaba: boolean }> {
  const respuesta = llegada.presentacionId
    ? await inventario.entrada(
        llegada.productoId,
        llegada.cantidad,
        'compra',
        true,
        llegada.clave,
        llegada.presentacionId,
      )
    : await inventario.entrada(llegada.productoId, llegada.cantidad, 'compra', llegada.enBultos, llegada.clave)
  if (llegada.vence !== '' && !avance.vencimientoAnotado) {
    await inventario.anotarVencimiento(llegada.productoId, llegada.unidadesQueVencen, llegada.vence)
    avance.vencimientoAnotado = true
  }
  return { yaEstaba: respuestaYaEstaba(respuesta) }
}
