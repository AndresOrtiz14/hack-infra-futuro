/**
 * Qué pedazo del historial de ventas se pide.
 *
 * POR QUÉ EXISTE: `listar()` traía TODAS las ventas del tenant, con todas sus
 * líneas, en cada pantalla que las necesitara — y el POS es una de ellas. Un
 * almacén con dos años de boletas abría la caja descargando decenas de miles de
 * filas para calcular ocho productos favoritos. Cada consumidor pide ahora la
 * ventana que de verdad usa.
 *
 * El tope no es negociable desde afuera: `LIMITE_MAXIMO` acota lo que un
 * cliente puede pedir en una sola llamada, aunque mande `limite=999999`.
 */
export interface FiltroComprobantes {
  /** Inclusive. Sin esto, se listan las ventas desde el principio. */
  desde?: Date;
  /** Inclusive: el adapter compara `<=`, así que un `hasta` a las 23:59:59 incluye todo ese día. */
  hasta?: Date;
  /** Vacío o ausente = todos los estados. */
  estados?: string[];
  /**
   * Lo que se escribió en el buscador de Mis ventas: número del papel, nombre
   * de un producto, o nombre/RUT del cliente. Vacío o ausente = sin buscador.
   *
   * SE APLICA EN LA BASE, no sobre lo que ya se trajo. El filtrado del lado del
   * cliente solo veía las 100 filas cargadas y contestaba "no hay ventas" por
   * las otras 109 del mes. El criterio exacto está en `condicionDeBusqueda()`.
   */
  busca?: string;
  /**
   * Con qué se pagó: 'efectivo', 'debito', 'credito', 'transferencia'... o
   * 'fiado', que no es un medio sino una venta sin cobro. "¿Cuánto entró por
   * débito hoy?" se contesta acá, con el resumen y la tabla mirando lo mismo.
   */
  medioPago?: string;
  /** Quién atendió: el id de la persona que hizo la venta. */
  vendedorId?: string;
  /**
   * De qué cliente (29-11-2026): "Últimas compras" de su ficha. Antes la
   * pantalla buscaba su nombre entre las últimas 50 ventas de todos.
   */
  clienteId?: string;
  /** Cuántas filas devolver. Se acota a `LIMITE_MAXIMO`. */
  limite?: number;
  /** Cuántas saltar, para la página siguiente. */
  offset?: number;
}

export const LIMITE_POR_DEFECTO = 100;

/**
 * 500 filas con sus líneas es una respuesta grande pero manejable. El cierre de
 * caja de un día movido y el resumen del mes entran acá; lo que no entra, se
 * pagina.
 */
export const LIMITE_MAXIMO = 500;

export interface PaginaComprobantes<T> {
  items: T[];
  /** Cuántas filas hay en total con ese filtro, ignorando límite y offset. */
  total: number;
}

/** Deja el filtro en valores sanos: límite dentro del tope y offset no negativo. */
export function normalizarFiltro(filtro: FiltroComprobantes = {}): Required<Pick<FiltroComprobantes, 'limite' | 'offset'>> &
  FiltroComprobantes {
  const pedido = filtro.limite ?? LIMITE_POR_DEFECTO;
  const busca = (filtro.busca ?? '').trim();
  const medioPago = (filtro.medioPago ?? '').trim();
  const vendedorId = (filtro.vendedorId ?? '').trim();
  const clienteId = (filtro.clienteId ?? '').trim();
  return {
    ...filtro,
    medioPago: medioPago === '' ? undefined : medioPago,
    vendedorId: vendedorId === '' ? undefined : vendedorId,
    clienteId: clienteId === '' ? undefined : clienteId,
    // Un buscador con espacios y nada más es un buscador vacío: se quita para
    // que no llegue como condición a la consulta.
    busca: busca === '' ? undefined : busca,
    limite: Math.max(1, Math.min(Math.trunc(pedido), LIMITE_MAXIMO)),
    offset: Math.max(0, Math.trunc(filtro.offset ?? 0)),
  };
}
