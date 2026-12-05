/**
 * DE QUÉ ES EL DEPÓSITO: la máquina puede depositar débito y crédito por
 * separado (débito al día hábil siguiente, crédito al otro) o juntos. Lo que se
 * concilia contra el depósito es solo lo vendido con ESE medio en el período:
 * comparar un depósito de débito contra débito más crédito inflaba la comisión
 * con todo el crédito, que todavía no había llegado.
 *
 * 'ambos' es lo de siempre, y es lo que tienen los depósitos de antes.
 */
export type MedioDelAbono = 'debito' | 'credito' | 'ambos';

export const MEDIOS_DEL_ABONO: readonly MedioDelAbono[] = ['debito', 'credito', 'ambos'];

/** Qué depósitos mirar, además del local de la sesión. */
export interface FiltroDeDepositos {
  /** Solo los que salieron de estas cuentas ("por cobrar" de cada máquina). */
  origenIds?: readonly string[];
}

/** Un abono de Transbank registrado (C4). */
export interface AbonoDeTarjeta {
  id: string;
  clave: string;
  /** ISO date (YYYY-MM-DD). */
  fecha: string;
  montoAbonado: number;
  /** Lo que se concilió (vendido con tarjeta que este abono cubre); null si no se declaró. */
  montoConciliado: number | null;
  /** La comisión implícita = conciliado − abonado; null si no se declaró período ni conciliado. */
  comision: number | null;
  desde: string | null;
  hasta: string | null;
  /** De qué medio es lo depositado. Los de antes son 'ambos'. */
  medio: MedioDelAbono;
  origenId: string;
  destinoId: string;
  gastoId: string | null;
  /**
   * Desde qué local se anotó (`null` = "Todos los locales", o de antes de que
   * se guardara: se lee como de todo el negocio). Lo pone el adapter desde la
   * sesión al escribir; al leer viene de la fila.
   */
  sucursalId?: string | null;
  /**
   * 'en-curso' es el RECLAMO de la clave (P5): la fila existe desde ANTES de
   * mover un peso, así que un proceso caído a mitad de camino deja rastro y el
   * reintento sabe que tiene que COMPLETAR, no empezar de cero. 'registrado' y
   * 'revertido' son los dos finales.
   */
  estado: 'en-curso' | 'registrado' | 'revertido' | 'anulado';
}

/**
 * Cuánto vive un reclamo de abono antes de considerarse MUERTO.
 *
 * Un abono completo son dos módulos y dos viajes de red (la transferencia
 * atómica y el gasto de la comisión): en el peor caso normal, un par de
 * segundos. 60 segundos deja pasar cualquier lentitud real y sigue siendo un
 * rato corto para el que quedó esperando en la otra pantalla. Por debajo de
 * eso, un reclamo es de alguien que está trabajando y NO se retoma.
 */
export const RECLAMO_DE_ABONO_VIVO_SEG = 60;

/**
 * Persistencia del abono como hecho (tabla `tesoreria_abonos_tarjeta`).
 * `buscarPorClave` sostiene la idempotencia; `listar` alimenta el reporte.
 */
export abstract class AbonosDeTarjetaPort {
  abstract guardar(abono: AbonoDeTarjeta): Promise<void>;
  abstract buscarPorClave(clave: string): Promise<AbonoDeTarjeta | null>;
  abstract buscarPorId(id: string): Promise<AbonoDeTarjeta | null>;
  /**
   * Pasa un depósito 'registrado' a 'anulado', con el motivo y quién lo anuló.
   * `false` si ya no estaba registrado (otra anulación ganó): no es un error.
   */
  abstract marcarAnulado(id: string, motivo: string): Promise<boolean>;
  /**
   * Los abonos del período para el reporte de conciliación.
   *
   * NO devuelve los reclamos 'en-curso' que nunca movieron plata: esa fila es
   * el rastro de un intento que se cayó antes de la transferencia, y listarla
   * ponía en la conciliación un abono fantasma —con monto y todo— por el que
   * no pasó un peso. Los 'en-curso' cuya transferencia SÍ entró se siguen
   * mostrando: ahí hay plata movida y un abono a medio terminar que alguien
   * tiene que completar (el listado trae su clave para poder reintentarlo).
   */
  abstract listar(desde: Date, hasta: Date): Promise<AbonoDeTarjeta[]>;
  /**
   * Los depósitos que dicen cubrir algún día entre `desde` y `hasta` (por su
   * período, no por la fecha en que llegaron), con el mismo criterio que
   * `listar`: sin los revertidos, los anulados ni los reclamos que nunca movieron plata.
   * Sirve para no contar dos veces los mismos días (y la misma comisión), y
   * para saber qué días de venta con tarjeta ya llegaron al banco.
   *
   * SOLO LOS DEL LOCAL DE LA SESIÓN (más los anotados para todo el negocio):
   * parado en un local, el depósito de otro local no cubre sus días ni los
   * bloquea. En "Todos los locales", todos. Con `origenIds`, solo los que
   * salieron de esas cuentas: el depósito de la máquina de Transbank no es el
   * de Mercado Pago aunque cubran los mismos días.
   */
  abstract cubrenElPeriodo(desde: Date, hasta: Date, filtro?: FiltroDeDepositos): Promise<AbonoDeTarjeta[]>;
  /**
   * P5: reclama la clave ANTES de tocar plata, apoyándose en el único
   * `(tenant_id, clave)` que ya existe en la tabla — INSERT con
   * ON CONFLICT DO NOTHING, jamás DO UPDATE (un upsert desarma el único).
   * `true` = este proceso ganó la clave y puede seguir; `false` = otra llamada
   * la tiene, y el que pierde relee para decidir (devolver lo ya registrado, o
   * avisar que está en curso). Es lo que impide que dos requests con la misma
   * clave pasen las dos el `buscarPorClave` en null y registren la comisión
   * dos veces.
   */
  abstract reclamar(abono: AbonoDeTarjeta): Promise<boolean>;
  /**
   * RETOMA un reclamo 'en-curso' que ya está MUERTO, y solo ese.
   *
   * Es la mitad que le faltaba a `reclamar`. El claim se ve desde el instante
   * en que entra, así que el duplicado más común —el segundo toque del doble
   * clic, 300 ms después— encontraba un 'en-curso' y seguía de largo "a
   * completar lo que faltó", corriendo el flujo entero en paralelo con el
   * dueño que todavía estaba trabajando. Acá el árbitro vuelve a ser la base:
   * un UPDATE condicionado a `estado='en-curso' AND reclamado_en <= now() −
   * antigüedad` que además REFRESCA `reclamado_en`. `true` = este proceso se
   * quedó con el reclamo muerto y puede continuarlo; `false` = el reclamo está
   * vivo (o ya terminó), y el caller relee para decidir qué contestar.
   */
  abstract retomar(clave: string, antiguedadSeg: number): Promise<boolean>;
  /**
   * Suelta el reclamo PROPIO cuando la operación se rechaza ANTES de mover
   * plata (saldo insuficiente, cuenta inexistente): la clave queda libre para
   * el reintento corregido.
   *
   * `abonoId` no es decorativo: sin él, el DELETE por (tenant, clave,
   * 'en-curso') borraba el reclamo VIVO de otro request —el que estaba
   * moviendo la plata— y dejaba la clave libre para que un tercero corriera en
   * paralelo. Solo borra filas 'en-curso': un abono terminado no se libera
   * nunca.
   */
  abstract liberar(clave: string, abonoId: string): Promise<void>;
}

/**
 * Lo que se vendió con tarjeta y las comisiones registradas en un período,
 * para la conciliación (C4-RF3). Lectura pura.
 */
export abstract class ConciliacionDeTarjetaPort {
  /**
   * Con `cuentaId`, solo lo que entró a esa cuenta: el depósito de una máquina
   * se concilia contra lo cobrado con ESA máquina, no con todas las del local.
   */
  abstract vendidoConTarjeta(desde: Date, hasta: Date, filtro?: { cuentaId?: string }): Promise<{ debito: number; credito: number }>;
  /** Lo mismo, día chileno por día (AAAA-MM-DD), solo los días con ventas con tarjeta. */
  /**
   * Partido además por la cuenta a la que entró (`cuentaId`, el "por cobrar"
   * de cada máquina), para que cada día se compare contra los depósitos de su
   * máquina. Con `cuentaIds`, solo esas cuentas.
   */
  abstract vendidoConTarjetaPorDia(
    desde: Date,
    hasta: Date,
    filtro?: { cuentaIds?: readonly string[] },
  ): Promise<Array<{ dia: string; cuentaId: string; debito: number; credito: number }>>;
  /** Suma de los gastos de la categoría "Comisiones de tarjeta" en el período. */
  abstract comisionesRegistradas(desde: Date, hasta: Date): Promise<number>;
}
