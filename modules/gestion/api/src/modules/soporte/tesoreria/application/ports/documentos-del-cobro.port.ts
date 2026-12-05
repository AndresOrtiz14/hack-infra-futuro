/**
 * LAS VENTAS QUE SE COBRAN TIENEN QUE EXISTIR Y SER DEL CLIENTE (revisión del 28-11).
 *
 * El cobro creía lo que mandaba la pantalla: un id de venta inventado, o el de
 * una venta de otro cliente, igual se imputaba, y el abono le bajaba la deuda a
 * quien se nombrara. Con "por transferencia", el cajero rebajaba un fiado sin
 * clave por `POST /cobros` en vez de por Fiado.
 *
 * Se cobra contra una venta o contra una nota de débito (que se cobra contra
 * ella misma); el cliente de la nota es el de su venta.
 */
export abstract class DocumentosDelCobroPort {
  /**
   * De los ids pedidos, los que existen en el negocio como venta o nota de
   * débito de ESE cliente, en minúsculas. Los que no existen, los de otro
   * cliente y los que ni siquiera son un id no vienen.
   */
  abstract deEseCliente(clienteId: string, documentoIds: string[]): Promise<Set<string>>;
}
