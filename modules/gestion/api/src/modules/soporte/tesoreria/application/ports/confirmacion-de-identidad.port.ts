/**
 * Puerto para autorizar una acción delicada con la clave de un ADMINISTRADOR
 * activo, tipeada de nuevo. La sesión no decide: el admin en su propia sesión
 * tipea su clave, y el cajero llama al jefe y el jefe la tipea sobre la sesión
 * del cajero — la autorización de supervisor del mostrador, sin cerrar nada.
 */
export abstract class ConfirmacionDeIdentidadPort {
  /** ¿Esta clave pertenece a algún administrador activo del negocio? */
  abstract confirmar(clave: string): Promise<boolean>;
}
