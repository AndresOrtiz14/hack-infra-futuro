/**
 * CREAR AL PRIMER USUARIO DEL NEGOCIO, con la clave que eligió quien se registra.
 *
 * POR QUÉ NO VA POR EL EVENTO `tenant.creado`. Los eventos de dominio se
 * guardan en la tabla del outbox para poder reintentarlos, así que mandar la
 * contraseña ahí sería dejarla escrita en la base, en texto plano y para
 * siempre. Por eso el alta la entrega por este camino, que no persiste nada.
 *
 * POR QUÉ NO PUEDE SER UNA VARIABLE DE ENTORNO. Hasta hoy el admin nacía con
 * una clave fija del servidor. Eso sirve para una demo de un solo negocio, pero
 * en un SaaS significa que o todos los clientes comparten la misma contraseña, o
 * el dueño tiene que dictársela a cada uno. Y si esa variable se cambia sin
 * anotarla, los negocios nuevos quedan encerrados afuera sin que nadie pueda
 * entrar. La elige quien se registra, en el momento.
 */
export interface AdminInicial {
  tenantId: string;
  /** El nombre del negocio, para el nombre del usuario ("Administrador de ..."). */
  nombreNegocio: string;
  username: string;
  /** En claro. Se hashea del otro lado y no se guarda ni se registra en ningún log. */
  password: string;
  /**
   * A dónde escribirle al dueño. `null` si no lo dio.
   *
   * Es el único dato con el que se puede identificar a alguien que perdió su
   * contraseña, y el único por el que podemos avisarle que se le termina la
   * prueba. Sin esto, un negocio que se registra solo queda incomunicado.
   */
  email?: string | null;
  /** Su dirección, para que el enlace del correo lo devuelva a SU negocio. */
  subdominio: string;
  /**
   * Si ese correo ya viene probado (se registró con Google).
   *
   * Cuando es `true` el usuario nace con el correo confirmado y NO se le manda
   * el correo de verificación: pedirle que confirme una casilla que Google
   * acaba de confirmar es hacerle un trámite para nada, y encima el primero que
   * ve del sistema.
   */
  emailVerificado?: boolean;
}

export abstract class AdminInicialPort {
  abstract crear(datos: AdminInicial): Promise<void>;

  /**
   * EL CORREO QUE GOOGLE CONFIRMA, o `null` si el token no vale.
   *
   * Vive en este puerto y no en uno nuevo porque es el mismo seam: tenancy no
   * sabe verificar nada de Google, identidad sí. Se pregunta ANTES de crear
   * nada, porque un token inválido tiene que cortar el alta cuando todavía no
   * hay negocio que dejar a medias.
   */
  abstract correoVerificadoDeGoogle(idToken: string): Promise<string | null>;
}
