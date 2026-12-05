/**
 * Autorizar con la clave de un ADMINISTRADOR activo, tipeada de nuevo. La
 * sesión no decide: el que carga la promo llama al jefe y el jefe la tipea
 * sobre esa sesión (mismo criterio que la caja y compras).
 */
export abstract class ConfirmacionDeAdminPort {
  /** ¿Esta clave pertenece a algún administrador activo del negocio? */
  abstract confirmar(clave: string): Promise<boolean>;
}
