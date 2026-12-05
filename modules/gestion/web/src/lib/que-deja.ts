import { IVA } from './precios'

/**
 * CUÁNTO DEJA UN PRODUCTO: UNA SOLA REGLA, PARA TODAS LAS PANTALLAS.
 *
 * El margen se mide contra el precio SIN IVA. Ese 19% nunca fue del negocio:
 * se le debe al SII, y contarlo como ganancia infla el número justo cuando se
 * está decidiendo qué precio poner.
 *
 * Estaba escrito de dos maneras al mismo tiempo. Productos y Recetas sacaban
 * el IVA; Reportes y Precio del día le restaban el costo al precio de góndola,
 * con IVA y todo. Con los datos reales, el mismo detergente ($2.205 de precio,
 * $1.235 de costo) dejaba $618 en una pantalla y $970 en la otra: $352 de IVA
 * disfrazados de ganancia, un 57% de más. El dueño miraba Reportes, veía que
 * "deja bien" y no tocaba el precio.
 *
 * Ahora la cuenta vive acá y las cuatro pantallas la piden. El IVA tampoco se
 * escribe de nuevo: sale de `lib/precios`, que es el espejo del backend.
 *
 * Es la MISMA cuenta que hace el servidor al costear una receta
 * (`recetas/application/receta.use-cases`: `neto = round(precio / 1,19)`,
 * `deja = neto - costo`, `margenPct = round(deja / costo * 100)`), así que los
 * números que llegan costeados desde el servidor y los que se calculan acá no
 * pueden discrepar.
 */

/** Un precio de góndola con lo que costó. */
export interface PrecioConCosto {
  /** Lo que paga el cliente, IVA incluido. En Reportes, lo vendido del período. */
  precio: number
  /** Lo que costó. `null` = no está cargado, y sin costo no hay margen que decir. */
  costo?: number | null
  /**
   * `'0'` exenta; cualquier otra cosa va gravada al 19%.
   *
   * ES OBLIGATORIA A PROPÓSITO. Mientras se podía omitir, la ausencia se
   * calculaba como gravada y en silencio: el dato que decide si se descuenta
   * ese 19% se podía olvidar sin que nada se pusiera rojo, que es exactamente
   * la puerta por la que se coló la doble regla que este archivo vino a cerrar.
   * La pantalla que todavía no sabe la tasa tiene que DECIRLO y no pintar el
   * número (ver `tasaSegunElCatalogo`), no omitir el campo.
   */
  tasaIva: string
  /**
   * El neto que YA calculó el servidor, con la tasa que llevaba cada línea el
   * día que se vendió. Cuando está, MANDA: la tasa que el producto tiene hoy en
   * el catálogo puede no ser la que se cobró entonces, y un reporte de marzo no
   * puede cambiar porque en agosto alguien corrigió la ficha del producto.
   *
   * Hoy solo lo manda `/reportes/ventas` una vez que despliegue el cambio de
   * `porProducto` en el backend; mientras llega `undefined`, la pantalla deriva
   * el neto de la tasa y lo dice al pie.
   */
  neto?: number | null
}

/** La frase que tiene que estar en toda pantalla que muestre un margen. */
export const EL_MARGEN_ES_SIN_IVA =
  'El margen se calcula sobre el precio sin IVA: ese 19% se le debe al SII, no es tuyo.'

/**
 * Lo mismo, para un producto que NO paga IVA: no se le descontó nada.
 *
 * Decirle a quien carga un exento que ese 19% se le debe al SII es mentirle
 * justo en la pantalla donde está eligiendo el precio: creería que el sistema
 * le sacó plata que no le sacó y lo pondría más arriba de lo que corresponde.
 */
export const EL_EXENTO_NO_LLEVA_IVA =
  'Este producto es exento: no se le descuenta IVA, lo que ves es lo que queda.'

/**
 * La frase que le toca a ESTE producto, para la pantalla que ya sabe su tasa.
 *
 * Las notas al pie de las tablas siguen usando `EL_MARGEN_ES_SIN_IVA` a secas,
 * y está bien: hablan de una columna con productos de las dos clases. Esto es
 * para el cartel pegado a UN número, donde la pantalla ya eligió la tasa tres
 * campos más arriba.
 */
export function elAvisoDelMargen(tasaIva: string): string {
  return tasaIva === '0' ? EL_EXENTO_NO_LLEVA_IVA : EL_MARGEN_ES_SIN_IVA
}

/**
 * El precio sin el IVA. En una línea exenta el precio ES el neto.
 *
 * SI EL SERVIDOR YA LO CALCULÓ, GANA ÉL. Ese neto sale de la tasa que llevaba
 * cada línea el día de la venta, que es el hecho; derivarlo acá es apenas la
 * mejor aproximación que se puede hacer con la tasa de hoy.
 *
 * Cuando hay que derivarlo, redondea al peso igual que el backend: en Chile no
 * hay centavos y un margen con decimales no se puede comparar contra el que
 * muestra el servidor.
 */
export function precioSinIva(p: PrecioConCosto): number {
  if (p.neto !== null && p.neto !== undefined) return p.neto
  return p.tasaIva === '0' ? p.precio : Math.round(p.precio / (1 + IVA))
}

/**
 * Cuánta plata deja, en pesos. `null` cuando no hay costo cargado.
 *
 * `null` no es cero: mostrar cero diría que ese producto no deja nada, y lo que
 * pasa es que todavía no se sabe. Un costo en cero sí es un número: deja todo
 * el neto.
 */
export function loQueDeja(p: PrecioConCosto): number | null {
  if (p.costo === null || p.costo === undefined) return null
  return precioSinIva(p) - p.costo
}

/**
 * Lo que deja sobre lo que cuesta, en porcentaje entero.
 *
 * `null` también con el costo en cero: ahí el porcentaje no existe (se dividiría
 * por cero) aunque la plata que deja sí.
 */
export function margenSobreElCosto(p: PrecioConCosto): number | null {
  if (!p.costo || p.costo <= 0) return null
  return Math.round(((precioSinIva(p) - p.costo) / p.costo) * 100)
}

/**
 * LA TASA DE CADA PRODUCTO, PARA LA PANTALLA QUE NO LA RECIBE CON SUS DATOS.
 *
 * Precio del día trae la planilla de precios, que no dice quién es exento, así
 * que va a buscar el catálogo en un segundo pedido. Mientras ese pedido está en
 * vuelo la respuesta es `null`, y `null` es "todavía no sé": la pantalla tiene
 * que mostrar el mismo guion que usa para "sin costo" en vez de un número que
 * después SALTA solo cuando llega el catálogo, sin ninguna señal de que cambió.
 *
 * Si el pedido FALLÓ no se puede esperar para siempre: a las seis de la mañana
 * la pantalla tiene que servir igual, así que se calcula todo como gravado, que
 * es lo que es casi todo en una góndola, y la nota al pie lo dice en voz alta.
 *
 * El producto que no está en el catálogo va gravado por la misma razón.
 */
export function tasaSegunElCatalogo(
  catalogo: Array<{ id: string; tasaIva: string }> | null,
  falloElCatalogo = false,
): (id: string) => string | null {
  if (catalogo === null) return () => (falloElCatalogo ? '19' : null)
  const porId = new Map(catalogo.map((p) => [p.id, p.tasaIva]))
  return (id: string) => porId.get(id) ?? '19'
}

/**
 * QUÉ DEJA UN PRODUCTO CON RECETA: los números, sin de dónde salieron.
 *
 * Recetas lo saca de la receta de cada producto (`/productos/:id/receta`, que
 * pide el módulo de recetas), costeada por el servidor, y lo dibuja
 * `components/QueDeja`.
 */
export interface PlatoQueDeja {
  id: string
  nombre: string
  /**
   * Lo que cuesta armarlo. `null` cuando a algún insumo le falta el costo o su
   * unidad no se puede pasar a la del stock: sumar los que sí se pueden daría un
   * costo más bajo que el real y un margen inventado.
   */
  costo: number | null
  /** Lo que se cobra, IVA incluido. */
  precio: number
  /** Lo que deja, SIN IVA: el IVA se le debe al SII, no es ganancia. */
  deja: number | null
  margenPct: number | null
  /** Cuántos insumos no tienen costo cargado, para poder decir qué falta. */
  insumosSinCosto: number
}

/**
 * Del que MENOS deja al que más: arriba va lo que hay que mirar.
 *
 * Los que no se pueden costear van al final y no primeros. `null` no es "deja
 * cero" sino "todavía no lo sé", y dejarlos arriba pondría al principio de la
 * lista justo a los que no tienen nada que decir. Entre ellos, por nombre, para
 * que la lista no se reordene sola de una carga a la otra.
 *
 * Se escribe acá porque Recetas arma sus filas de a una receta por producto y
 * nadie se las ordena.
 */
export function ordenarPorLoQueDeja(platos: PlatoQueDeja[]): PlatoQueDeja[] {
  return [...platos].sort((a, b) => {
    if (a.deja === null && b.deja === null) return a.nombre.localeCompare(b.nombre, 'es')
    if (a.deja === null) return 1
    if (b.deja === null) return -1
    return a.deja - b.deja
  })
}
