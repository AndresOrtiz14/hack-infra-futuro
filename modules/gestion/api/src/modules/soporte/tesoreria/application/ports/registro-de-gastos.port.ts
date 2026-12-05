/**
 * Lo que tesorería necesita del módulo de COMPRAS para registrar la comisión
 * de Transbank como gasto (C4-RN2): asegurar la categoría por nombre y
 * registrar el gasto. Es un puerto porque son dos módulos: la implementación
 * vive en infraestructura y llama a los casos de uso de compras.
 */
export abstract class RegistroDeGastosPort {
  /** Devuelve la categoría con ese nombre, creándola si no existe (idempotente). */
  abstract asegurarCategoria(nombre: string): Promise<{ id: string }>;
  abstract registrarGasto(input: {
    /**
     * El id del gasto, cuando el que llama ya lo necesita antes (el gasto del
     * cajón descuenta la caja con `gasto:{id}` antes de anotarlo). Manda sobre
     * el que se derivaría de la clave.
     */
    id?: string;
    categoriaId: string;
    descripcion: string;
    monto: number;
    fecha: Date;
    /** La cuenta de la que tesorería descuenta el gasto (vía `gasto.registrado`). */
    cuentaId: string;
    /** En el vocabulario de compras; el ACL de tesorería lo traduce. */
    medioPago: string;
    /**
     * P5: la clave que hace del gasto el MISMO gasto en cada reintento. El
     * adapter deriva de acá el id del gasto (determinístico por tenant+clave),
     * así que reintentar con la misma clave reescribe la misma fila en vez de
     * crear otra — y el descuento en tesorería, idempotente por `gasto:{id}`,
     * tampoco se duplica. Sin clave, cada llamada es un gasto nuevo (el
     * comportamiento de siempre para gastos manuales).
     */
    claveIdempotencia?: string;
    /**
     * El gasto es del LOCAL donde está parada la sesión (lo que se paga con la
     * plata del cajón), no General del negocio como la comisión de la máquina.
     */
    delLocal?: boolean;
  }): Promise<{ id: string }>;
  /**
   * Anula un gasto que registró tesorería (la comisión de un depósito que se
   * anula). Idempotente: si ya estaba anulado, no hace nada.
   */
  abstract anularGasto(id: string): Promise<void>;
  /** Las categorías de gasto activas, para que el cajero elija sin tener el módulo de Gastos. */
  abstract listarCategorias(): Promise<Array<{ id: string; nombre: string }>>;
}

/** El nombre fijo de la categoría donde va la comisión, para que el contador la encuentre. */
export const CATEGORIA_COMISIONES_DE_TARJETA = 'Comisiones de tarjeta';
