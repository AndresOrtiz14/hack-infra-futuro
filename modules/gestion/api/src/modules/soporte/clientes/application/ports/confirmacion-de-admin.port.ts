/**
 * Autorizar con la clave de un ADMINISTRADOR activo, tipeada de nuevo. La
 * sesión no decide: el cajero llama al jefe y el jefe la tipea sobre la sesión
 * del cajero (mismo criterio que la caja, `ConfirmacionDeIdentidadPort`).
 */
export abstract class ConfirmacionDeAdminPort {
  /** ¿Esta clave pertenece a algún administrador activo del negocio? */
  abstract confirmar(clave: string): Promise<boolean>;
}
