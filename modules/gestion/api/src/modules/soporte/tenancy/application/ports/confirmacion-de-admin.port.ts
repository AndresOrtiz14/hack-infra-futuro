/**
 * Autorizar con la clave de un ADMINISTRADOR activo, tipeada de nuevo (mismo
 * criterio que la caja, las compras y los traspasos): la sesión no decide,
 * decide la clave. Lo usa el código SII del local (24-10-2026).
 */
export abstract class ConfirmacionDeAdminPort {
  /** ¿Esta clave pertenece a algún administrador activo del negocio? */
  abstract confirmar(clave: string): Promise<boolean>;
}
