/**
 * CORRER UN TRABAJO DENTRO DE UN NEGOCIO CONCRETO.
 *
 * Casi todo el sistema sabe en qué negocio está porque la sesión lo dice. Los
 * flujos que arrancan SIN sesión no: quien abre el enlace de "recupera tu
 * contraseña" no está logueado en ninguna parte, y el negocio recién se sabe
 * DESPUÉS de encontrar el token, que se busca entre todos.
 *
 * Sin este puerto, esos casos de uso corrían el resto de su trabajo contra el
 * negocio equivocado (o contra ninguno) y los repositorios fallaban con un
 * "identificador inválido" que no le decía nada a nadie.
 *
 * Es un puerto y no `TenantContext` directo para que la capa de aplicación no
 * dependa de la infraestructura del contexto: el doble de los tests solo
 * ejecuta el trabajo y listo.
 */
export abstract class ContextoDeNegocioPort {
  abstract enElNegocio<T>(tenantId: string, trabajo: () => Promise<T>): Promise<T>;
}
