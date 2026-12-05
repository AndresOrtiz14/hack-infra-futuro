/**
 * LAS VENTAS QUE SE COBRARON Y QUEDARON SIN SU DOCUMENTO.
 *
 * Una venta arma su documento en el buzón de eventos (`comprobante.emitido`).
 * Si no hay folios, el buzón lo intenta unas tres horas y se rinde: la venta
 * queda cobrada y sin boleta. El reintento existe (la bandeja de detenidos del
 * buzón), pero ninguna pantalla lo usaba, y el aviso le decía al comerciante
 * que pidiera folios "para las próximas ventas": las que ya quedaron sin
 * boleta no tenían cómo salir.
 *
 * El puerto es la mitad del buzón que le importa a fiscal: cuáles quedaron
 * detenidas y devolver una a la cola. Cómo se guarda eso es asunto del buzón.
 */
export interface VentaDetenidaSinBoleta {
  ventaId: string;
  /** La fila del buzón que se devuelve a la cola. */
  filaId: string;
  /** 'boleta' o 'factura'. */
  tipoDocumento: string;
  /** Si lleva IVA: decide si hacen falta folios de la boleta común o de la exenta. */
  afecta: boolean;
}

export abstract class VentasSinBoletaPort {
  /** Las detenidas del negocio; con `ventaIds`, solo esas. */
  abstract detenidas(ventaIds: readonly string[] | null): Promise<VentaDetenidaSinBoleta[]>;
  /** Devuelve la fila a la cola, con sus intentos en cero. `false` si ya no estaba detenida. */
  abstract devolverALaCola(filaId: string): Promise<boolean>;
}
