/**
 * LAS PARTES DE LA PANTALLA STOCK, y cómo se nombran en la dirección.
 *
 * Vive acá y no adentro de la pantalla porque es la traducción entre una
 * dirección y la pestaña que se dibuja: `/inventario?ver=vencimientos` es Stock
 * parado en esa parte, y esa correspondencia se prueba sola.
 *
 * NINGUNA DE ESTAS PARTES ES UN ÍTEM DEL MENÚ. Vencimientos y Mermas lo fueron;
 * eran dos líneas para llegar a la misma pantalla a la que ya llevaba "Stock".
 * Hoy se ven apenas entras, y la dirección con la parte la ofrece el "Ver todo"
 * de la tarjeta "Se está por vencer" del Resumen.
 */
/** Las partes de Stock: todas son pestañas de la misma pantalla. */
export type Vista = 'todos' | 'bajo' | 'negativo' | 'vencer' | 'merma'

/**
 * Cómo se llama cada parte en la dirección: `/inventario?ver=vencimientos`.
 *
 * En la URL van las palabras que se leen en la pestaña ("vencimientos",
 * "mermas") y adentro los nombres cortos de siempre: el que copia la dirección
 * y se la manda a otro está mandando algo que se lee, no un código interno.
 */
export const PARAMETRO_POR_VISTA: Partial<Record<Vista, string>> = {
  bajo: 'para-reponer',
  negativo: 'con-faltante',
  vencer: 'vencimientos',
  merma: 'mermas',
}
const VISTA_POR_PARAMETRO: Record<string, Vista> = {
  ...Object.fromEntries(
    Object.entries(PARAMETRO_POR_VISTA).map(([vista, parametro]) => [parametro, vista as Vista]),
  ),
  // El nombre del módulo, en singular, es lo primero que alguien prueba a mano.
  merma: 'merma',
}

/**
 * Las dos partes que traen SECCIÓN PROPIA abajo, con su encabezado.
 *
 * Se llamaba `DESDE_EL_MENU` de cuando eran ítems del menú. Ya no lo son, y el
 * nombre decía lo contrario de lo que hace: lo que marca es que la parte se
 * dibuja como una sección aparte, con título, sin el buscador de fichas, y que
 * hay que llevarla a la vista al abrirla.
 */
export const PARTES_CON_ENCABEZADO: Vista[] = ['vencer', 'merma']

/**
 * De qué módulo cuelga cada parte que el negocio prende y apaga de a una en
 * Configuración.
 *
 * Las pestañas de siempre (todos, para reponer, con faltante) no están acá: son
 * Stock mismo, y quien entra a `/inventario` ya tiene stock.
 */
// La merma no está: desde el 24-10-2026 es parte de Stock, sin interruptor.
const MODULO_POR_VISTA: Partial<Record<Vista, string>> = {
  vencer: 'vencimientos',
}

/**
 * En qué parte de Stock deja parada la dirección.
 *
 * Lo que no se reconoce cae en "todos": una dirección vieja o mal escrita
 * muestra el Stock de siempre, que es lo que la persona espera de `/inventario`,
 * y no una pantalla en blanco.
 */
export function vistaDesdeParametro(parametro: string | null): Vista {
  return VISTA_POR_PARAMETRO[parametro ?? ''] ?? 'todos'
}

/**
 * LA PARTE QUE ESTE NEGOCIO PUEDE MOSTRAR DE VERDAD.
 *
 * Con el módulo de merma apagado, `/inventario?ver=mermas` dibujaba el
 * encabezado "Mermas", su explicación, y abajo una tarjeta vacía: la sección no
 * existe, pero igual se ofrecía. Una parte apagada cae en el Stock de siempre,
 * que es lo que esa dirección todavía puede dar.
 *
 * `undefined` significa "la configuración del negocio no llegó todavía", igual
 * que en `puedeVer`: ahí no se filtra, para no mostrar Stock un instante y
 * saltar a Mermas cuando llega la respuesta.
 */
export function vistaPermitida(vista: Vista, modulosDelNegocio: string[] | undefined): Vista {
  const modulo = MODULO_POR_VISTA[vista]
  if (modulo === undefined || modulosDelNegocio === undefined) return vista
  return modulosDelNegocio.includes(modulo) ? vista : 'todos'
}

/**
 * CON QUÉ PARÁMETRO TIENE QUE QUEDAR ESCRITA LA DIRECCIÓN. `null` = sin ninguno.
 *
 * Una parte, una sola dirección. El alias en singular (`?ver=merma`) abre la
 * misma sección, así que la misma pestaña tenía dos direcciones y el que copiaba
 * la suya para mandársela a otro mandaba cualquiera de las dos. Al llegar se
 * reescribe por la buena, y el alias sigue sirviendo para escribirlo a mano.
 *
 * Sirve además para la parte apagada: ahí `vistaPermitida` devuelve "todos" y
 * esto deja la dirección en `/inventario` pelado, sin el parámetro que no lleva
 * a ningún lado.
 */
export function parametroCanonico(vista: Vista): string | null {
  return PARAMETRO_POR_VISTA[vista] ?? null
}

/**
 * SI HAY QUE LLEVAR LA SECCIÓN A LA VISTA.
 *
 * Las tres condiciones importan:
 *
 * 1. Que la parte tenga sección propia abajo. Las pestañas de siempre son la
 *    misma tabla de fichas: no hay ninguna sección a la que llevar la vista.
 * 2. Que la sección esté DIBUJADA. Al entrar con la dirección los stocks
 *    todavía no llegaron y no hay nodo al que scrollear: el efecto de montaje no hacía
 *    nada, y como la parte no volvía a cambiar, no se intentaba nunca más.
 * 3. Que no se la haya llevado ya. Cada recarga de datos vuelve a pasar por
 *    acá, y saltar de nuevo mientras la persona lee es peor que no saltar.
 */
export function hayQueLlevarALaVista(input: {
  vista: Vista
  dibujada: boolean
  yaLlevada: Vista | null
}): boolean {
  if (!PARTES_CON_ENCABEZADO.includes(input.vista)) return false
  return input.dibujada && input.yaLlevada !== input.vista
}

