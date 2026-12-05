import { UniqueEntityId } from '@shared/domain/unique-entity-id';

/** El turno recién abierto: con qué foto y en qué instante. */
export interface AperturaDeCaja {
  cierreId: string;
  /** El saldo congelado al abrir (RN-21), leído bajo el lock de la caja. */
  saldoAlAbrir: number;
  /** El instante de apertura, estampado por el SERVIDOR dentro de la transacción. */
  fecha: Date;
  /**
   * Con lo contado: cuánto se ajustó porque el cajón no era lo anotado
   * (negativo = había menos). `null` si se abrió sin decir lo contado (las
   * pantallas de antes, que anotaban el ajuste por su cuenta).
   */
  ajusteAlAbrir: number | null;
  /**
   * El descuadre del último cierre que quedó asentado recién ahora (cierres de
   * antes de que el cierre lo anotara solo). 0 si no había nada pendiente.
   */
  descuadreAnteriorAsentado: number;
}

/**
 * ABRIR EL TURNO DE CAJA COMO UNA SOLA SECCIÓN CRÍTICA (P7 + P2).
 *
 * Antes la apertura era comprobar-y-después-escribir en transacciones
 * separadas, y cada hueco tenía su accidente:
 *
 *  - dos aperturas simultáneas (la tablet y el celular del dueño) pasaban las
 *    dos el "¿hay turno abierto?" y el día quedaba arqueado DOS veces;
 *  - nadie comprobaba que la caja estuviera ACTIVA: cualquier pantalla con el
 *    id abría turno sobre una caja apagada, sin necesidad de carrera;
 *  - la hora la mandaba el NAVEGADOR: una tablet con el reloj atrasado abría
 *    el turno en el pasado y el arqueo volvía a sumar todo lo de ese desfase,
 *    que ya estaba dentro de la foto del saldo — sobrante fantasma del tamaño
 *    del atraso del reloj;
 *  - y la foto del saldo se leía en otra transacción que la hora, así que un
 *    cobro en el medio quedaba adentro de la foto Y después del corte: contado
 *    dos veces.
 *
 * La implementación exige LOCAL CONCRETO (abrir turno es escribir; desde el
 * consolidado se rechaza como toda escritura), toma la fila de la caja con
 * FOR UPDATE, verifica activa + turno único (por cuenta y por local) DENTRO de
 * esa transacción, estampa `fecha` con el reloj del servidor y congela
 * `saldoAlAbrir` del mismo instante, bajo el mismo candado. La última palabra
 * la tienen los índices únicos de `1785410000000-TurnoUnicoDeCaja`, traducidos
 * a `CajaYaAbiertaException`.
 *
 * Lanza `CuentaNoEncontradaException`, `CuentaInactivaException` o
 * `CajaYaAbiertaException`.
 */
export abstract class AperturaDeCajaPort {
  /**
   * Con `contado`, ABRIR CON LO CONTADO EN UN SOLO PASO (y bajo el mismo
   * candado): si el último cierre de la caja todavía no dejó su descuadre en el
   * kardex, se asienta primero; después, si lo contado no es lo anotado, se
   * anota la diferencia como "Ajuste al abrir la caja" un instante ANTES de la
   * apertura; y la foto queda en lo contado. Antes eran tres llamadas de la
   * pantalla, y un corte en el medio dejaba el ajuste anotado sin turno, o el
   * turno abierto con un monto que nadie contó.
   */
  abstract abrir(cuentaId: UniqueEntityId, contado?: number | null): Promise<AperturaDeCaja>;
}
