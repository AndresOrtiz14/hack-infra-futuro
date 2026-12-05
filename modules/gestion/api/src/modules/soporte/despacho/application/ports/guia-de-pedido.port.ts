/**
 * La guía de despacho de un pedido, en el circuito `con_guia`.
 *
 * Vive como puerto aunque los remitos sean de este mismo módulo: la ruta no
 * tiene por qué saber cómo se arma un remito, y así el día que la guía la emita
 * otro sistema, la ruta no se entera.
 */
export abstract class GuiaDePedidoPort {
  /**
   * Saca la mercadería del depósito: emite la guía del pedido y baja el stock.
   *
   * Se llama al cargar el camión, que es cuando la mercadería deja de estar en
   * el depósito de verdad.
   */
  abstract despachar(pedidoId: string): Promise<void>;

  /**
   * Vuelve al depósito: anula la guía de ese pedido y repone el stock.
   *
   * Es lo que faltaba para que el camión que vuelve con mercadería rechazada no
   * dejara al sistema diciendo que sigue en la calle.
   */
  abstract devolver(pedidoId: string): Promise<void>;

  /**
   * Vuelve PARTE de lo que salió: el cliente se quedó con menos.
   *
   * `aMerma` es la diferencia del pan: lo que vuelve de un almacén ya es "de
   * ayer" y casi nunca se revende, así que reponerlo al depósito como si fuera
   * fresco haría que el sistema diga que hay pan que nadie va a comprar. Con
   * `aMerma` vuelve al stock Y sale como pérdida, que es lo que de verdad pasó.
   */
  abstract devolverParcial(input: {
    devoluciones: Array<{ productoId: string; cantidad: number }>;
    referencia: string;
    aMerma: boolean;
  }): Promise<void>;
}
