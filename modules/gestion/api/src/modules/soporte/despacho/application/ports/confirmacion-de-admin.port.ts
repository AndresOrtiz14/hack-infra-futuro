/**
 * Autorizar con la clave de un ADMINISTRADOR activo, tipeada de nuevo (mismo
 * criterio que anular un cobro o una compra): la sesión no decide, decide la
 * clave.
 */
export abstract class ConfirmacionDeAdminPort {
  /** ¿Esta clave pertenece a algún administrador activo del negocio? */
  abstract confirmar(clave: string): Promise<boolean>;
}
