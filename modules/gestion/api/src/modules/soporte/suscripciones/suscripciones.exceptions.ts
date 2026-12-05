import { ErrorDeNegocio } from '@shared/error-de-negocio';

/** Base de todo lo que lanza el cobro del plan con tarjeta. */
export abstract class ErrorDeSuscripciones extends ErrorDeNegocio {}

/**
 * La pasarela está apagada: producción mientras GESTIO no tenga cuenta en Flow.
 *
 * El mensaje es el mismo que muestra la pantalla (O3-RF13), para que el que
 * llegue por la API sepa igual qué hacer para activar su plan hoy.
 */
export class PasarelaApagadaException extends ErrorDeSuscripciones {
  readonly code = 'PASARELA_APAGADA';

  constructor() {
    super(
      'El pago con tarjeta se habilita muy pronto. Para activar tu plan hoy escríbenos a contacto@higestio.com.',
    );
  }
}

export class PlanDeCobroInvalidoException extends ErrorDeSuscripciones {
  readonly code = 'PLAN_INVALIDO';

  constructor(plan: unknown) {
    super(`No existe el plan "${String(plan)}". El plan que se vende es HiGestio.`);
  }
}

/**
 * Lo que ve el comerciante cuando pide pagar un plan que ya no se vende. Es el
 * mismo texto de tenancy (un test los compara), para que diga lo mismo venga
 * por donde venga: registrarse, probar otro plan o pagar con tarjeta.
 */
export const MENSAJE_PLAN_NO_SE_OFRECE = 'Ese plan ya no se ofrece: elige el plan HiGestio';

/**
 * Se pidió pagar un plan que existe pero ya no se vende (Pro, desde el
 * 15-09-2026). Mismo código que en tenancy, así que responde 400: lo que vino en
 * el pedido no sirve, no choca con el estado del negocio.
 */
export class PlanNoSeOfreceException extends ErrorDeSuscripciones {
  readonly code = 'PLAN_NO_SE_OFRECE';

  constructor() {
    super(MENSAJE_PLAN_NO_SE_OFRECE);
  }
}

export class PeriodicidadInvalidaException extends ErrorDeSuscripciones {
  readonly code = 'PERIODICIDAD_INVALIDA';

  constructor(periodicidad: unknown) {
    super(`No existe el cobro "${String(periodicidad)}". Se paga mensual o anual.`);
  }
}

export class EstadoSuscripcionInvalidoException extends ErrorDeSuscripciones {
  readonly code = 'ESTADO_SUSCRIPCION_INVALIDO';

  constructor(estado: unknown) {
    super(`Estado de suscripción inválido: "${String(estado)}".`);
  }
}

export class ProveedorDeCobroInvalidoException extends ErrorDeSuscripciones {
  readonly code = 'PROVEEDOR_DE_COBRO_INVALIDO';

  constructor(proveedor: unknown) {
    super(`Proveedor de cobro inválido: "${String(proveedor)}".`);
  }
}

/**
 * Ya hay una suscripción cobrando: contratar otra encima sería cobrarle dos
 * veces el mes a la misma tarjeta. Para pagar con otra tarjeta está "Cambiar
 * tarjeta".
 */
export class SuscripcionYaVigenteException extends ErrorDeSuscripciones {
  readonly code = 'SUSCRIPCION_YA_VIGENTE';

  constructor() {
    super(
      'Tu negocio ya tiene una suscripción con tarjeta. Si quieres pagar con otra tarjeta, usa Cambiar tarjeta.',
    );
  }
}

export class SuscripcionNoVigenteException extends ErrorDeSuscripciones {
  readonly code = 'SUSCRIPCION_NO_VIGENTE';

  constructor() {
    super('Tu negocio no tiene una suscripción con tarjeta activa.');
  }
}

export class SuscripcionNoEncontradaException extends ErrorDeSuscripciones {
  readonly code = 'SUSCRIPCION_NO_ENCONTRADA';

  constructor() {
    super('No encontramos esa suscripción.');
  }
}

export class NegocioParaCobrarNoEncontradoException extends ErrorDeSuscripciones {
  readonly code = 'NEGOCIO_NO_ENCONTRADO';

  constructor() {
    super('No encontramos tu negocio. Vuelve a entrar e intenta de nuevo.');
  }
}

/** Flow exige un correo para inscribir la tarjeta: ahí manda los comprobantes. */
export class FaltaCorreoParaCobrarException extends ErrorDeSuscripciones {
  readonly code = 'FALTA_CORREO_PARA_COBRAR';

  constructor() {
    super(
      'Para pagar con tarjeta necesitamos un correo donde mandarte los comprobantes. Agrégalo en Configuración, en los datos del negocio.',
    );
  }
}

/**
 * La pasarela no aceptó el correo con que se crea el cliente. Flow contesta
 * "email is not valid" cuando el correo está mal escrito, y también cuando no le
 * parece de verdad: en el sandbox lo rechazó con uno de example.com.
 *
 * Antes salía como PASARELA_NO_RESPONDE ("no pudimos conectar"), que era falso
 * y no decía qué arreglar. El correo va en el mensaje para que se note el error
 * de tipeo.
 */
export class CorreoNoSirveParaCobrarException extends ErrorDeSuscripciones {
  readonly code = 'CORREO_NO_SIRVE_PARA_COBRAR';

  constructor(correo: string) {
    super(
      `La pasarela de pago no acepta el correo ${correo}, que es donde manda los comprobantes. Revisa que esté bien escrito en tu usuario o en los datos del negocio (Configuración, Mi negocio) y vuelve a intentar.`,
    );
  }
}

/** La pasarela no reconoce el token que llegó a la confirmación. */
export class PagoNoEncontradoException extends ErrorDeSuscripciones {
  readonly code = 'PAGO_NO_ENCONTRADO';

  constructor() {
    super('La pasarela no reconoce ese pago.');
  }
}

/**
 * Hay demasiados pedidos sobre el pago de este negocio esperando su turno, o
 * otro servidor lo tiene tomado hace rato.
 *
 * Se rechaza en vez de dejarlo esperando sin fin: quien apretó el botón puede
 * apretarlo de nuevo, y la pasarela reintenta sola sus avisos.
 */
export class PagoDelPlanOcupadoException extends ErrorDeSuscripciones {
  readonly code = 'PAGO_DEL_PLAN_OCUPADO';

  constructor() {
    super('Ya hay un pago de tu plan en curso. Espera un momento y vuelve a intentar.');
  }
}

/**
 * La pasarela no contestó o contestó algo que no se entiende.
 *
 * El detalle técnico (servicio, código de Flow) va aparte y nunca viaja por
 * HTTP: el filtro lo escribe en el log porque este código responde 502.
 */
export class PasarelaNoRespondeException extends ErrorDeSuscripciones {
  readonly code = 'PASARELA_NO_RESPONDE';

  constructor(readonly detalleTecnico: string) {
    super('No pudimos conectar con la pasarela de pago. Intenta de nuevo en unos minutos.');
  }
}

/** La tarjeta no pasó el cobro de lo que se sumó: no cambió nada. */
export class CobroDeAdicionalesRechazadoException extends ErrorDeSuscripciones {
  readonly code = 'COBRO_DE_ADICIONALES_RECHAZADO';

  constructor() {
    super('Tu tarjeta rechazó el cobro de los adicionales y no cambió nada. Revísala o cámbiala en Configuración, pestaña Plan.');
  }
}
