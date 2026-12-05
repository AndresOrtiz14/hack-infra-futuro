/**
 * ¿Esta clave es la de un administrador activo del negocio? Lo sabe identidad
 * (que además frena a las cinco malas del mismo usuario); fiscal manda la
 * clave y recibe sí o no, nunca ve un hash.
 *
 * Es la autorización de supervisor de la casa: lo delicado lo aprueba la clave
 * de un administrador tipeada de nuevo, no el rol de la sesión que está
 * abierta.
 */
export abstract class ClaveDeAdminPort {
  abstract confirmar(clave: string): Promise<boolean>;
}
