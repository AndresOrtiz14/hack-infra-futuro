/**
 * Cómo trabaja ESTE negocio: `al_entregar` o `con_guia`.
 *
 * Son dos formas reales y ninguna es la correcta. La distribuidora chica
 * entrega y factura en el mismo acto; la grande carga el camión con guías y
 * factura después en la oficina. Forzar una sola dejaba a la mitad del rubro
 * ajustando el stock a mano.
 *
 * Es un puerto y no una llamada a tenancy por la razón de siempre.
 */
export abstract class CircuitoDeDespachoPort {
  abstract actual(): Promise<'al_entregar' | 'con_guia'>;
}
