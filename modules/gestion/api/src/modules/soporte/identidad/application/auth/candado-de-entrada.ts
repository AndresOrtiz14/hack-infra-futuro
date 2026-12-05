import { uuidCanonico } from '@shared/domain/uuid-canonico';
import { DemasiadosIntentosDeEntradaException } from '../../identidad.exceptions';
import { ReglaDeIntentos, RegistroDeIntentosPort } from '../ports/registro-de-intentos.port';

const UN_MINUTO = 60_000;
const QUINCE_MINUTOS = 15 * UN_MINUTO;

/**
 * Cinco fallos de la misma cuenta desde la misma IP: esa pareja espera, y cada
 * vez un poco más si insiste (1 minuto, después 5, después 15).
 *
 * Corto al principio a propósito: el que más cae acá es la cajera con las
 * mayúsculas puestas, no un atacante. El que sigue probando llega rápido a los
 * quince.
 *
 * ES EL ÚNICO BLOQUEO DE UNA CUENTA, y va siempre con el lugar (29-11-2026).
 * Hasta acá había además uno de la cuenta desde cualquier IP (20 fallos en 15
 * minutos), y con eso un extraño que supiera la dirección del negocio dejaba
 * al dueño afuera desde su casa probando claves contra `admin`, una y otra
 * vez. Ahora el que prueba se bloquea a sí mismo y el dueño entra desde su
 * mostrador.
 */
export const REGLA_CUENTA_E_IP: ReglaDeIntentos = {
  maximo: 5,
  ventanaMs: QUINCE_MINUTOS,
  bloqueosMs: [UN_MINUTO, 5 * UN_MINUTO, QUINCE_MINUTOS],
};

/**
 * Treinta fallos desde un mismo lugar, contra cualquier cuenta: ese lugar
 * espera quince minutos.
 *
 * Es el tope por IP, aparte del de la pareja. Frena al que prueba `admin` en
 * un negocio tras otro desde la misma conexión, que con el tope de la pareja
 * tendría cinco intentos por negocio. Treinta no los junta un local con varias
 * cajeras equivocándose: son seis cuentas bloqueadas seguidas.
 *
 * No lo borra entrar bien ni cambiar la clave: si no, el que prueba claves
 * ajenas entraría a su propia cuenta cada tanto para volver a empezar.
 */
export const REGLA_LUGAR: ReglaDeIntentos = { maximo: 30, ventanaMs: QUINCE_MINUTOS, bloqueosMs: [QUINCE_MINUTOS] };

/** Cinco claves actuales malas al cambiarse la propia, y espera quince minutos. */
export const REGLA_CLAVE_PROPIA: ReglaDeIntentos = { maximo: 5, ventanaMs: QUINCE_MINUTOS, bloqueosMs: [QUINCE_MINUTOS] };

/** Quién intenta entrar: la cuenta (ver `cuentaPorUsuario` y `cuentaPorCorreo`) y desde dónde. */
export interface IntentoDeEntrada {
  cuenta: string;
  /** La IP de la petición, o `null` si no se sabe (un test, un script). */
  ip: string | null;
}

/**
 * La cuenta de quien entra con usuario y clave: el negocio y el usuario.
 *
 * El negocio va CANÓNICO: Postgres acepta el mismo uuid en mayúsculas, entre
 * llaves o sin guiones, y con el valor crudo cada forma de escribirlo era un
 * contador nuevo. El usuario va en minúsculas y sin espacios, como lo guarda
 * `NombreUsuario`.
 */
export function cuentaPorUsuario(negocioId: string | null | undefined, username: string): string {
  return `usuario:${uuidCanonico(negocioId) ?? 'sin-negocio'}:${username.trim().toLowerCase()}`;
}

/**
 * La cuenta de quien entra con el correo, EN UN NEGOCIO: el correo y el
 * negocio donde ese correo tiene usuario (29-11-2026).
 *
 * Antes la cuenta era el correo solo, que abre todos sus negocios. Con eso
 * cualquiera podía registrar un negocio propio con el correo de un dueño y su
 * propia clave: probaba cuatro claves contra el dueño, entraba bien al suyo, y
 * el tope quedaba en cero. Ahora cada negocio del correo lleva su cuenta, y
 * entrar bien en uno solo borra la de ese.
 *
 * Sin negocio es el correo que no está en ninguno: igual se cuenta, para que
 * el bloqueo no diga qué correos existen.
 */
export function cuentaPorCorreo(correo: string, negocioId: string | null = null): string {
  const base = `correo:${correo.trim().toLowerCase()}`;
  if (negocioId === null) return base;
  return `${base}|negocio:${uuidCanonico(negocioId) ?? negocioId}`;
}

/** La llave de la clave actual al cambiarse la propia, por usuario. */
export function llaveDeClavePropia(usuarioId: string): string {
  return `clave-propia:${uuidCanonico(usuarioId) ?? usuarioId}`;
}

/**
 * DE QUÉ "LUGAR" VIENE EL INTENTO.
 *
 * Una IPv4 es un lugar. Una IPv6 no: cada casa recibe un bloque /64 entero y
 * puede estrenar una dirección por intento. Por eso en IPv6 se cuenta el /64,
 * que es lo que de verdad identifica a la conexión. Las IPv4 escritas como
 * IPv6 (`::ffff:200.1.1.1`) se cuentan como la IPv4 que son.
 */
export function lugarDelIntento(ip: string | null | undefined): string {
  if (!ip) return 'desconocido';
  const direccion = ip.slice(0, 64).split('%')[0].toLowerCase();
  if (direccion.startsWith('::ffff:') && direccion.includes('.')) return direccion.slice('::ffff:'.length);
  if (!direccion.includes(':')) return direccion;

  const [antes, despues, ...sobra] = direccion.split('::');
  if (sobra.length > 0) return direccion;
  const cabeza = antes === '' ? [] : antes.split(':');
  const cola = despues === undefined ? [] : despues === '' ? [] : despues.split(':');
  const grupos =
    despues === undefined ? cabeza : [...cabeza, ...Array<string>(Math.max(0, 8 - cabeza.length - cola.length)).fill('0'), ...cola];
  if (grupos.length < 4) return direccion;
  return `${grupos
    .slice(0, 4)
    .map((g) => (parseInt(g, 16) || 0).toString(16))
    .join(':')}::/64`;
}

/** La fecha más reciente, o `null` si no hay ninguna. */
export function laMasReciente(fechas: Array<Date | null | undefined>): Date | null {
  let mas: Date | null = null;
  for (const fecha of fechas) {
    if (fecha != null && (mas === null || fecha.getTime() > mas.getTime())) mas = fecha;
  }
  return mas;
}

/**
 * EL TOPE DE INTENTOS, al entrar con contraseña.
 *
 * El tope de pedidos por IP que ya había (10 por minuto) frena a uno solo
 * probando muy rápido, pero no a quien prueba despacio, y el usuario `admin`
 * existe en todos los negocios. Este cuenta fallos:
 *
 * - `REGLA_CUENTA_E_IP`: 5 fallos de esa cuenta desde ese lugar en 15 minutos,
 *   con bloqueos de 1, 5 y 15 minutos si se repite. Bloquea a esa pareja, no a
 *   la cuenta: el dueño entra desde otro lugar.
 * - `REGLA_LUGAR`: 30 fallos desde ese lugar, contra cualquier cuenta, en 15
 *   minutos.
 *
 * El intento se cuenta ANTES de comparar la clave (y se borra si sale bien):
 * así una ráfaga en paralelo no pasa entera mientras la primera compara.
 * Mientras dura el bloqueo NO se mira la clave: contestar distinto a la buena
 * le diría al que está probando que acertó. Entrar bien borra lo anotado de
 * la pareja, y cambiar la clave también (ver `liberarUsuario` y
 * `validoDesde`). Al lugar se le anotan solo los fallos (`fallo`), y no los
 * borra nada.
 */
export class CandadoDeEntrada {
  constructor(private readonly registro: RegistroDeIntentosPort) {}

  /**
   * Cuenta este intento, o corta con `DEMASIADOS_INTENTOS` (429) si la pareja
   * cuenta y lugar, o el lugar, está bloqueado. `validoDesde` es el último
   * cambio de clave de la cuenta: lo anotado antes en la pareja no cuenta.
   */
  async intentar(intento: IntentoDeEntrada, ahora: Date, validoDesde: Date | null = null): Promise<void> {
    await this.intentarEnVarias([{ cuenta: intento.cuenta, validoDesde }], intento.ip, ahora);
  }

  /**
   * Lo mismo que `intentar`, para un intento que prueba varias cuentas a la
   * vez: entrar con el correo prueba la clave en cada negocio de ese correo.
   * Cada cuenta se cuenta con su propio cambio de clave, todas en un solo paso,
   * y si una está bloqueada desde este lugar, el intento entero espera.
   */
  async intentarEnVarias(
    cuentas: Array<{ cuenta: string; validoDesde: Date | null }>,
    ip: string | null,
    ahora: Date,
  ): Promise<void> {
    const hasta = await this.registro.anotarIntento(
      [
        ...cuentas.map(({ cuenta, validoDesde }) => ({
          llave: this.deLaPareja({ cuenta, ip }),
          regla: REGLA_CUENTA_E_IP,
          validoDesde,
        })),
        // El lugar solo se mira: se le anota el intento si la clave sale mala
        // (`fallo`), así entrar bien no le suma nada. Y ningún cambio de clave
        // lo libera, porque cuenta los fallos contra todas las cuentas.
        { llave: llaveDelLugar(ip), regla: REGLA_LUGAR, validoDesde: null, soloMirar: true },
      ],
      ahora,
    );
    if (hasta !== null) {
      throw new DemasiadosIntentosDeEntradaException((hasta.getTime() - ahora.getTime()) / 1000);
    }
  }

  /**
   * La clave salió mala: se le anota al lugar. Si ya estaba bloqueado no se
   * anota nada más, igual que en las otras llaves.
   */
  async fallo(intento: IntentoDeEntrada, ahora: Date): Promise<void> {
    await this.registro.anotarIntento(
      [{ llave: llaveDelLugar(intento.ip), regla: REGLA_LUGAR, validoDesde: null }],
      ahora,
    );
  }

  /**
   * Entró bien: se olvida lo anotado de la pareja. Lo del lugar no: si no, el
   * que prueba claves ajenas entraría a la suya cada tanto para empezar de cero.
   */
  async exito(intento: IntentoDeEntrada): Promise<void> {
    await this.registro.olvidar(this.deLaPareja(intento));
  }

  /** La clave actual al cambiarse la propia: cuenta el intento o corta con 429. */
  async intentarClavePropia(usuarioId: string, ahora: Date, validoDesde: Date | null = null): Promise<void> {
    const hasta = await this.registro.anotarIntento(
      [{ llave: llaveDeClavePropia(usuarioId), regla: REGLA_CLAVE_PROPIA }],
      ahora,
      validoDesde,
    );
    if (hasta !== null) {
      throw new DemasiadosIntentosDeEntradaException((hasta.getTime() - ahora.getTime()) / 1000);
    }
  }

  async aciertoClavePropia(usuarioId: string): Promise<void> {
    await this.registro.olvidar(llaveDeClavePropia(usuarioId));
  }

  /**
   * CAMBIAR LA CLAVE LIBERA LA CUENTA: su usuario y su correo desde cada lugar
   * desde donde se intentó, y el tope de la clave propia. Sin esto, la cajera
   * bloqueada por las mayúsculas seguía esperando quince minutos aunque el
   * dueño ya le hubiera puesto una clave nueva. El tope del lugar no se toca:
   * no es de esta cuenta.
   */
  async liberarUsuario(usuario: {
    negocioId: string | null;
    username: string;
    email: string | null;
    usuarioId: string;
  }): Promise<void> {
    const cuentas = [cuentaPorUsuario(usuario.negocioId, usuario.username)];
    // El correo EN ESTE NEGOCIO: cambiarse la clave en otro negocio con el
    // mismo correo no libera nada de acá (29-11-2026).
    if (usuario.email) cuentas.push(cuentaPorCorreo(usuario.email, usuario.negocioId ?? 'sin-negocio'));
    for (const cuenta of cuentas) {
      // La llave de la cuenta sola ya no se anota (29-11-2026); se sigue
      // borrando por lo que haya quedado en memoria de antes del despliegue.
      await this.registro.olvidar(`entrada:${cuenta}`);
      await this.registro.olvidarLasQueEmpiezanCon(`entrada:${cuenta}|`);
    }
    await this.registro.olvidar(llaveDeClavePropia(usuario.usuarioId));
  }

  private deLaPareja(intento: IntentoDeEntrada): string {
    return `entrada:${intento.cuenta}|lugar:${lugarDelIntento(intento.ip)}`;
  }
}

/**
 * La llave del lugar, contra todas las cuentas. Empieza distinto que las de las
 * cuentas (`entrada:`) para que liberar una cuenta no la alcance nunca.
 */
export function llaveDelLugar(ip: string | null | undefined): string {
  return `entrada-lugar:${lugarDelIntento(ip)}`;
}
