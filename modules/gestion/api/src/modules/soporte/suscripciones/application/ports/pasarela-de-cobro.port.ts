import { Periodicidad, PlanContratado, Tarjeta } from '../../domain/value-objects/plan-contratado';

/**
 * Cuál pasarela está enchufada. `apagada` es la de producción mientras GESTIO
 * no tenga cuenta en Flow (O3-RF1): no cobra nada y lo dice.
 */
export type NombreDePasarela = 'flow' | 'simulada' | 'apagada';

export interface ClienteParaCobrar {
  negocioId: string;
  nombre: string;
  correo: string;
}

export interface SolicitudDeInscripcion {
  /** A qué suscripción vuelve el navegador después de inscribir la tarjeta. */
  suscripcionId: string;
  clienteExternoId: string;
  /** La simulada arma con esto la página del front que hace de pasarela. */
  subdominio: string;
  /** El origen del front desde donde se pidió pagar, ya validado. `null` = el subdominio. */
  origenDeVuelta: string | null;
}

/** Adónde mandar al navegador a inscribir la tarjeta, y con qué token la pasarela la reconoce. */
export interface InscripcionPreparada {
  url: string;
  /**
   * El mismo que la pasarela devuelve a la vuelta. Se guarda para preguntarle
   * cómo terminó la inscripción si la vuelta nunca llega.
   */
  token: string;
}

export interface ResultadoDeInscripcion {
  inscrita: boolean;
  clienteExternoId: string | null;
  tarjeta: Tarjeta | null;
}

/** Un cobro de la suscripción, de un mes o de un año (en Flow, un importe o `invoice`). */
export interface CobroExterno {
  /** Identifica el cobro en la pasarela. Es la referencia única del pago. */
  referencia: string;
  estado: 'pagado' | 'impago' | 'anulado';
  /** La pasarela intentó cobrarlo y la tarjeta lo rechazó. */
  rechazado: boolean;
  monto: number;
  periodoDesde: Date;
  /** Hasta cuándo cubre, EXCLUSIVO: el instante en que empieza el período siguiente. */
  periodoHasta: Date;
  /** La orden de pago con que se pagó, si la pasarela la informa. */
  ordenDePago: string | null;
}

export interface SuscripcionExterna {
  id: string;
  /** La pasarela la dio por terminada: no va a cobrar nunca más. */
  terminada: boolean;
  cancelaAlFinDelPeriodo: boolean;
  /** Tiene cobros vencidos sin pagar. */
  morosa: boolean;
  proximoCobro: Date | null;
  cobros: CobroExterno[];
}

/**
 * SI LAS LLAVES DE LA PASARELA FIRMAN, sin cobrarle a nadie.
 *
 * `llavesFirman` es `null` cuando no hay llaves que comprobar: la apagada y la
 * simulada no hablan con nadie. `ambiente` solo lo tiene la de verdad.
 *
 * NUNCA LLEVA LAS LLAVES NI PARTE DE ELLAS, ni lo que la pasarela conteste en
 * texto: el detalle es escrito acá, con el HTTP y el código que devolvió.
 */
export interface ComprobacionDeLaPasarela {
  llavesFirman: boolean | null;
  ambiente: 'sandbox' | 'produccion' | null;
  detalle: string;
}

export interface SolicitudDeSuscripcion {
  clienteExternoId: string;
  plan: PlanContratado;
  /** Cada cuánto se cobra: es otro plan en la pasarela, con otro intervalo. */
  periodicidad: Periodicidad;
  /** Lo que se cobra cada vez: el mes, o el año entero. */
  monto: number;
  /**
   * El día del primer cobro. `null` cobra el primer período al suscribir; una
   * fecha lo corre hasta ahí: para el negocio que ya tiene pagado el plan, o
   * para el mes gratis del anual.
   */
  inicio: Date | null;
}

/** Un cargo puntual a la tarjeta inscrita, fuera de la suscripción. */
export interface CargoAlInstante {
  clienteExternoId: string;
  monto: number;
  asunto: string;
  /** Estable: repetir el mismo cargo con la misma referencia no lo cobra dos veces. */
  referencia: string;
}

export interface ResultadoDelCargo {
  /** `false` es que la tarjeta o la pasarela lo rechazaron: no se cobró nada. */
  pagado: boolean;
  ordenDePago: string | null;
}

export type TipoDeAdicional = 'sucursal' | 'usuario' | 'pack';

/** Cuánto de un tipo de adicional va en la suscripción, y a qué precio mensual. */
export interface LineaDeAdicional {
  tipo: TipoDeAdicional;
  precio: number;
  cantidad: number;
}

/** Lo que la pasarela contesta cuando se le pregunta por un pago que avisó. */
export interface PagoNotificado {
  ordenDePago: string;
  estado: 'pendiente' | 'pagado' | 'rechazado' | 'anulado';
}

/**
 * EL COBRO CON TARJETA, MENSUAL O ANUAL, SIN SABER QUIÉN COBRA (O3-RF1).
 *
 * Flow hoy; la simulada para desarrollo y pruebas; la apagada para producción
 * mientras no haya cuenta. Sumar Mercado Pago después es escribir otro
 * adaptador: nada de acá ni del dominio sabe cómo se llama cada servicio.
 *
 * NINGÚN MÉTODO CONFÍA EN LO QUE LLEGA DEL NAVEGADOR O DEL AVISO. Los que
 * reciben un token lo usan para PREGUNTARLE a la pasarela qué pasó (O3-RN1).
 */
export abstract class PasarelaDeCobroPort {
  abstract readonly nombre: NombreDePasarela;

  /** Crea el cliente en la pasarela y devuelve su identificador. */
  abstract registrarCliente(cliente: ClienteParaCobrar): Promise<string>;

  /** La dirección a la que se manda al navegador para inscribir la tarjeta. */
  abstract prepararInscripcion(solicitud: SolicitudDeInscripcion): Promise<InscripcionPreparada>;

  /** Con el token de la vuelta, qué quedó inscrito. */
  abstract resultadoDeInscripcion(token: string): Promise<ResultadoDeInscripcion>;

  /** Suscribe al cliente al plan, con el monto que decide el backend (O3-RN3). */
  abstract crearSuscripcion(solicitud: SolicitudDeSuscripcion): Promise<SuscripcionExterna>;

  /**
   * La suscripción que el cliente YA TIENE en la pasarela a ese plan y que
   * sigue cobrando (ni terminada ni cancelándose), o `null` si no hay. Es lo
   * que se pregunta antes de crear una: si la pasarela la creó y la respuesta
   * se perdió, crear otra le cobra la tarjeta dos veces. Si no puede
   * preguntar, lanza: no se crea a ciegas.
   */
  abstract suscripcionVivaDelCliente(solicitud: SolicitudDeSuscripcion): Promise<SuscripcionExterna | null>;

  abstract consultarSuscripcion(suscripcionExternaId: string): Promise<SuscripcionExterna>;

  /** Con el token de un aviso de pago, qué pago es y en qué quedó. */
  abstract consultarPago(token: string): Promise<PagoNotificado>;

  /** Deja de cobrar desde el período siguiente; el actual ya está pagado. */
  abstract cancelarAlFinDelPeriodo(suscripcionExternaId: string): Promise<SuscripcionExterna>;

  /**
   * Cobra al instante a la tarjeta inscrita. Una tarjeta que no pasa contesta
   * `pagado: false`; si la pasarela no responde, lanza y no se sabe el resultado.
   */
  abstract cobrarAlInstante(cargo: CargoAlInstante): Promise<ResultadoDelCargo>;

  /**
   * Deja la suscripción con estas cantidades de adicionales, que se cobran desde
   * el próximo período: no generan cobro ni prorrateo. Repetirlo no cambia nada.
   */
  abstract fijarAdicionales(suscripcionExternaId: string, lineas: LineaDeAdicional[]): Promise<void>;

  /**
   * SI LAS LLAVES FIRMAN BIEN, DE SOLO LECTURA: no crea clientes, no crea
   * planes y no cobra. Es lo único que se puede hacer para saber si la pasarela
   * quedó bien configurada sin esperar a que un cliente intente pagar.
   */
  abstract comprobarLlaves(): Promise<ComprobacionDeLaPasarela>;
}
