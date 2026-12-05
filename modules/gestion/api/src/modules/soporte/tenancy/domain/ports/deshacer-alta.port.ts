/**
 * DESHACER UN ALTA QUE QUEDÓ A MEDIAS (19-10-2026).
 *
 * El alta guarda el negocio, su configuración, su local principal y su primer
 * usuario en pasos separados (cada repositorio en su transacción). Si uno de
 * los últimos falla, quedaba un negocio con el subdominio tomado y sin nadie
 * que pudiera entrar, y quien se registraba no podía volver a intentar con el
 * mismo nombre. Esto borra lo que alcanzó a quedar, incluido el `tenant.creado`
 * que todavía no salió del buzón, para que nadie siembre un negocio que no está.
 */
export abstract class DeshacerAltaPort {
  abstract deshacer(tenantId: string): Promise<void>;
}
