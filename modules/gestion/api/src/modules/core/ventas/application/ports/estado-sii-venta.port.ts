/**
 * EN QUÉ VA LA BOLETA DE CADA VENTA ANTE EL SII.
 *
 * El estado de la venta ('emitida') solo dice que se cobró: no distingue la
 * boleta que el SII ya aceptó de la que sigue en la cola o de la que lleva un
 * día trabada. Esto lo dice fiscal, que es quien sabe, por un contrato propio
 * de ventas (mismo trato que `FolioAsignadoVentaPort`).
 *
 * - `aceptada`   el SII la aceptó.
 * - `esperando`  va en camino, dentro del plazo.
 * - `trabada`    pasó el plazo sin salir, o salió y no se sabe si llegó.
 * - `sin_boleta` la venta se cobró y su documento nunca se armó.
 * - `rechazada`  el SII la rechazó.
 */
export type EstadoSiiDeVenta = 'aceptada' | 'esperando' | 'trabada' | 'sin_boleta' | 'rechazada';

export interface EstadoSiiLeido {
  estado: EstadoSiiDeVenta;
  /** La venta sin boleta que el sistema dejó de intentar sola: se emite con el botón. */
  sePuedeEmitir: boolean;
  /** Solo en la rechazada: lo que dijo el SII. */
  motivo?: string | null;
}

export abstract class EstadoSiiVentaPort {
  /** `ventaId → estado`, en lote. La venta a la que no le aplica (comprobante interno) no aparece. */
  abstract porVenta(ventaIds: readonly string[]): Promise<Map<string, EstadoSiiLeido>>;
}
