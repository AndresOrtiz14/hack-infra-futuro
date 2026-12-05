/**
 * EL TURNO DE CAJA DEL LOCAL, VISTO DESDE VENTAS (03-11-2026).
 *
 * `'sin-caja'`: el local nunca abrió turno (o no hay un local concreto). Ese
 * negocio no usa el cuadre, y venderle sin turno no es un olvido.
 */
export type EstadoDelTurnoDeCaja = 'abierto' | 'cerrado' | 'sin-caja';

export abstract class TurnoDeCajaPort {
  abstract estadoEnElLocal(): Promise<EstadoDelTurnoDeCaja>;
}
