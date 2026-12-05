/**
 * QUÉ SE LE DICE AL QUE NO ENCONTRÓ NADA EN MIS VENTAS.
 *
 * Decía siempre "No hay ventas en este período", incluso con algo escrito en el
 * buscador. Eran dos mentiras encima: la búsqueda solo miraba las 100 filas
 * cargadas, así que la boleta existía; y aunque no existiera, la frase culpa al
 * período cuando el que no encontró fue el buscador. El que la leía cerraba la
 * pantalla convencido de que esa venta no se había hecho.
 *
 * Ahora la búsqueda la resuelve la base, así que cuando dice que no hay, no
 * hay. Pero tiene que decir de qué no hay: de lo buscado, no del mes.
 */
export function mensajeSinVentas(busca: string, pluralDeVenta: string, unaVenta = 'venta'): string {
  const texto = busca.trim()
  if (texto === '') return `No hay ${pluralDeVenta} en este período.`
  // EN EL VOCABULARIO DEL NEGOCIO, como el resto de la pantalla. Si el negocio
  // les cambió el nombre a sus ventas, un cartel que hable de "ventas" justo acá
  // se lee como si fuera de otro sistema, y es el cartel que aparece cuando la
  // persona ya no está encontrando lo que busca.
  //
  // Se repite lo buscado para que se vea el dedo pegado en la tecla: casi
  // siempre el "no encontré" es un "17" que quedó escrito como "177".
  return `No se encontró ninguna ${unaVenta} con "${texto}" en este período. Prueba con otro número, otro producto o cambiando el rango de fechas.`
}
