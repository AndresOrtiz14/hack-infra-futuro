/**
 * LA CUENTA DE CAJA DONDE ENTRA LO QUE COBRA UNA MÁQUINA (M3-RF2).
 *
 * "Mercado Pago por cobrar" o "TUU por cobrar", una por proveedor y por local.
 * La crea tesorería, que es la dueña de las cuentas: este módulo solo pide que
 * exista y se queda con su id.
 */
export abstract class CuentaDeLaMaquinaPort {
  /**
   * El id de la cuenta de ese proveedor en ese local. Si no existe la crea; si
   * el dueño la había apagado, la vuelve a prender. Idempotente: dos máquinas
   * creadas a la vez en el mismo local terminan en la misma cuenta.
   */
  abstract asegurar(params: { clave: string; nombre: string; sucursalId: string }): Promise<string>;
}
