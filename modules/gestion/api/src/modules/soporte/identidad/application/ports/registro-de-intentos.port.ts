/** Cuántos fallos se aguantan, en cuánto tiempo, y cuánto dura cada bloqueo. */
export interface ReglaDeIntentos {
  maximo: number;
  ventanaMs: number;
  /**
   * Cuánto dura el primer bloqueo, el segundo, y de ahí en adelante el último.
   * Un solo valor es un bloqueo parejo. Si el último bloqueo terminó hace más
   * de una ventana, se vuelve a empezar desde el primero.
   */
  bloqueosMs: readonly number[];
}

/** Una llave y la regla con que se cuenta. */
export interface LlaveConRegla {
  llave: string;
  regla: ReglaDeIntentos;
  /**
   * El último cambio de clave que vale para ESTA llave, si no es el de la
   * llamada. `null` dice que ningún cambio de clave la libera: es el caso de
   * la llave de un lugar, que cuenta los fallos contra todas las cuentas, y
   * que no puede quedar en cero porque alguien se cambió su propia clave.
   */
  validoDesde?: Date | null;
  /**
   * Solo se mira si está bloqueada, sin anotarle este intento. Es para la que
   * cuenta fallos y no intentos (la del lugar): esa se anota después, si la
   * clave salió mala.
   */
  soloMirar?: boolean;
}

/**
 * DÓNDE SE ANOTAN LOS INTENTOS: de entrar a una cuenta, con la clave del
 * administrador, o con la clave actual al cambiarse la propia.
 *
 * Es un puerto porque hoy vive en la memoria del proceso (Railway corre una
 * sola réplica, y un reinicio que borra los contadores solo le regala unos
 * minutos a quien estaba probando claves), y el día que haya dos réplicas
 * tiene que pasar a la base sin tocar a nadie que lo use. Por eso todo es
 * `Promise`, aunque la versión en memoria no espere nada.
 *
 * La llave la arma quien llama (`entrada:...`, `clave-admin:...`): este puerto
 * no sabe de cuentas ni de negocios, solo cuenta.
 */
export abstract class RegistroDeIntentosPort {
  /**
   * MIRA Y ANOTA EN UN SOLO PASO.
   *
   * Si alguna de las llaves está bloqueada, devuelve hasta cuándo (la más
   * lejana) y no anota nada. Si no, anota ESTE intento como fallo en todas y
   * devuelve `null`; si después resulta bueno, quien llama lo borra con
   * `olvidar`. Contar el intento antes de saber cómo salió es lo que impide que
   * una ráfaga en paralelo pase entera mientras la primera todavía compara la
   * clave: mirar y anotar por separado dejaba pasar diez donde iban cinco.
   *
   * `validoDesde` es el último cambio de clave: lo anotado antes no cuenta, y
   * así cambiar la clave libera la cuenta aunque el cambio lo haya hecho otro
   * proceso (un script de soporte contra la base). Una llave que trae el suyo
   * (`LlaveConRegla.validoDesde`) se cuenta con ese.
   */
  abstract anotarIntento(llaves: LlaveConRegla[], ahora: Date, validoDesde?: Date | null): Promise<Date | null>;

  /** Borra todo lo anotado de esa llave: fallos y bloqueo. */
  abstract olvidar(llave: string): Promise<void>;

  /** Borra todas las llaves que empiezan así (las de una cuenta desde cada IP). */
  abstract olvidarLasQueEmpiezanCon(prefijo: string): Promise<void>;
}
