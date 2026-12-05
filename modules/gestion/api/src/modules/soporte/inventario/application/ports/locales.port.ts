/**
 * Los locales abiertos del negocio, visto desde inventario.
 *
 * Existe porque el stock ahora es de cada local: cuando nace un producto hay
 * que abrirle una ficha en TODOS, y para eso inventario necesita saber cuáles
 * son. Es un puerto y no una llamada directa a tenancy por la razón de siempre:
 * inventario no depende de tenancy, depende de un contrato.
 */
export abstract class LocalesPort {
  /** Ids de los locales abiertos del tenant activo. Nunca vacío: siempre hay casa matriz. */
  abstract listarAbiertos(): Promise<string[]>;
}
