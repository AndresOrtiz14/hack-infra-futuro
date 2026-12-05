import { Logger } from '@nestjs/common';
import { diaChileno } from '@shared/domain/dia-chileno';
import {
  CargoAlInstante,
  ClienteParaCobrar,
  CobroExterno,
  ComprobacionDeLaPasarela,
  InscripcionPreparada,
  LineaDeAdicional,
  PagoNotificado,
  PasarelaDeCobroPort,
  ResultadoDeInscripcion,
  ResultadoDelCargo,
  SolicitudDeInscripcion,
  SolicitudDeSuscripcion,
  SuscripcionExterna,
  TipoDeAdicional,
} from '../../application/ports/pasarela-de-cobro.port';
import { Periodicidad, PlanContratado } from '../../domain/value-objects/plan-contratado';
import {
  CorreoNoSirveParaCobrarException,
  PagoNoEncontradoException,
  PasarelaNoRespondeException,
} from '../../suscripciones.exceptions';
import { EnlacesDeCobro } from '../configuracion/configuracion-de-pasarela';
import { ClienteFlow, ErrorDeFlow } from './cliente-flow';
import { fechaDeFlow, finDePeriodoDeFlow } from './fechas-de-flow';

type Objeto = Record<string, unknown>;

/**
 * Intervalo de cobro de un plan de Flow (`plans/create`, `interval`): 1 diario,
 * 2 semanal, 3 mensual y 4 anual, cada uno `interval_count` veces (1).
 */
const INTERVALO: Readonly<Record<Periodicidad, number>> = { mensual: 3, anual: 4 };

/**
 * El plan que se le pregunta a Flow para comprobar las llaves. NO EXISTE NI SE
 * CREA: se pregunta justamente para que Flow conteste que no existe.
 */
const PLAN_PARA_COMPROBAR = 'higestio-comprobacion-de-llaves';

/** Lo que Flow contesta cuando el plan no existe (HTTP 401, código 501). */
const CODIGO_PLAN_QUE_NO_EXISTE = 501;

const NOMBRE_DEL_PLAN: Readonly<Record<PlanContratado, string>> = {
  inicio: 'HiGestio',
};

const NOMBRE_DEL_PERIODO: Readonly<Record<Periodicidad, string>> = { mensual: '', anual: ' anual' };

const NOMBRE_DEL_ADICIONAL: Readonly<Record<TipoDeAdicional, string>> = {
  sucursal: 'Sucursal adicional',
  usuario: 'Usuario adicional',
  pack: 'Pack de usuarios',
};

/** `customer/charge`, `payment/getStatus`: 2 es pagado. */
const ESTADO_PAGADO = 2;

/**
 * Flow contesta esto (HTTP 400, código 1605) cuando el `commerceOrder` ya se
 * pagó: lo confirmó el sandbox el 09-11-2026. Es lo que hace seguro reintentar.
 */
const CODIGO_ORDEN_YA_PAGADA = 1605;

/**
 * EL NOMBRE DEL ÍTEM DE FLOW LLEVA EL MONTO, por lo mismo que el id de un plan:
 * un precio nuevo es un ítem nuevo, y así se reusa el que ya existe.
 */
export function nombreDelItemEnFlow(tipo: TipoDeAdicional, precio: number): string {
  return `${NOMBRE_DEL_ADICIONAL[tipo]} ${precio}`;
}

/**
 * EL IDENTIFICADOR DEL PLAN EN FLOW LLEVA EL MONTO.
 *
 * Flow no deja editar el monto de un plan que ya tiene clientes suscritos
 * (`plans/edit`: "sólo se puede modificar el campo trial_period_days"). Si el
 * id fuera solo `higestio-pyme`, el día que suba el precio los clientes nuevos
 * quedarían cobrando el precio viejo sin que nada avise. Con el monto en el id,
 * un precio nuevo es un plan nuevo, y los que ya pagaban siguen en el suyo.
 *
 * El anual es otro plan en Flow (otro intervalo), y su id lo dice. El mensual
 * NO cambia de forma: `higestio-inicio-39990` es el plan en que ya hay gente
 * suscrita, y otro id crearía un plan nuevo al lado.
 */
export function idDelPlanEnFlow(plan: PlanContratado, periodicidad: Periodicidad, monto: number): string {
  return periodicidad === 'anual' ? `higestio-${plan}-anual-${monto}` : `higestio-${plan}-${monto}`;
}

/**
 * LA PASARELA DE VERDAD: Flow (https://developers.flow.cl/api).
 *
 * Qué servicio usa cada paso, según la documentación:
 *
 * - cliente: `customer/create`, con `externalId` = id del negocio.
 * - inscribir la tarjeta: `customer/register` con `url_return`; el navegador va
 *   a `url + "?token=" + token`, y Flow vuelve con un POST a `url_return` que
 *   trae `token`, que se consulta con `customer/getRegisterStatus`.
 * - el plan: `plans/get` y, si no existe, `plans/create` (mensual o anual,
 *   con el `urlCallback` del aviso de pagos).
 * - el primer cobro corrido (lo pagado que sigue corriendo, o el mes gratis
 *   del anual): `subscription_start` en `subscription/create`.
 * - suscribir: `subscription/create`; leerla: `subscription/get`; cancelar al
 *   final del período: `subscription/cancel` con `at_period_end=1`.
 * - antes de suscribir, las que el cliente ya tiene: `customer/getSubscriptions`.
 * - el aviso de un pago: Flow manda un POST con `token` al `urlCallback` del
 *   plan, y el pago se consulta con `payment/getStatus`.
 *
 * LO QUE LA DOCUMENTACIÓN NO DECÍA, Y SE CONFIRMÓ CONTRA EL SANDBOX (18 y
 * 19-09-2026, de punta a punta con la tarjeta de prueba):
 * - el `urlCallback` del plan recibe un POST con `token` unos tres minutos
 *   después de cada cobro, también el primero, y ese token se consulta con
 *   `payment/getStatus`.
 * - los importes que trae `subscription/get` NO traen `payment`, así que la
 *   orden de pago no se lee de ahí y el aviso aplica lo leído a todas las
 *   suscripciones revisadas (ver `ConfirmarPagoNotificadoUseCase`). Quien sí
 *   la trae es `invoice/get`.
 * - las fechas vienen en hora de Chile, y `period_end` es el último día cubierto.
 * - `customer/register` sobre un cliente con tarjeta la REEMPLAZA.
 * - `plans/get` de un plan que no existe contesta 401 con código 501, un
 *   rechazo como cualquier otro: se toma como "no existe" y se crea.
 * - `customer/create` rechaza con 401 un correo que no le parece real
 *   ("email is not valid"): es el correo del negocio, no una caída.
 */
export class PasarelaFlowAdapter extends PasarelaDeCobroPort {
  readonly nombre = 'flow' as const;
  private readonly logger = new Logger(PasarelaFlowAdapter.name);
  /** Los planes que ya se confirmaron en Flow en este proceso: no se vuelven a preguntar. */
  private readonly planesListos = new Set<string>();
  /** Los ítems de adicionales ya ubicados en Flow, por nombre. */
  private readonly itemsListos = new Map<string, string>();

  constructor(
    private readonly flow: ClienteFlow,
    private readonly enlaces: EnlacesDeCobro,
  ) {
    super();
  }

  async registrarCliente(cliente: ClienteParaCobrar): Promise<string> {
    let respuesta: Objeto;
    try {
      respuesta = await this.flow.post('customer/create', {
        name: cliente.nombre,
        email: cliente.correo,
        externalId: cliente.negocioId,
      });
    } catch (error) {
      if (error instanceof ErrorDeFlow && error.esRechazo && /email is not valid/i.test(error.message)) {
        throw new CorreoNoSirveParaCobrarException(cliente.correo);
      }
      throw comoFallaDeLaPasarela(error);
    }
    return exigirTexto(respuesta, 'customerId', 'customer/create');
  }

  async prepararInscripcion(solicitud: SolicitudDeInscripcion): Promise<InscripcionPreparada> {
    const respuesta = await this.pedir(() =>
      this.flow.post('customer/register', {
        customerId: solicitud.clienteExternoId,
        url_return: this.enlaces.retornoDeLaInscripcion(solicitud.suscripcionId),
      }),
    );
    const url = exigirTexto(respuesta, 'url', 'customer/register');
    const token = exigirTexto(respuesta, 'token', 'customer/register');
    // Así lo pide la documentación: url + "?token=" + token.
    return { url: `${url}?token=${encodeURIComponent(token)}`, token };
  }

  async resultadoDeInscripcion(token: string): Promise<ResultadoDeInscripcion> {
    const respuesta = await this.pedir(() => this.flow.get('customer/getRegisterStatus', { token }));
    const marca = texto(respuesta, 'creditCardType');
    const ultimos = texto(respuesta, 'last4CardDigits');
    return {
      // `status` viene como texto en la especificación ('1' registrado, '0' no).
      inscrita: texto(respuesta, 'status') === '1',
      clienteExternoId: texto(respuesta, 'customerId'),
      // Solo marca y últimos 4 (O3-RN2): el BIN que Flow también manda en
      // `cardNumber` no se lee ni se guarda.
      tarjeta: marca !== null && ultimos !== null ? { marca, ultimos4: ultimos.slice(-4) } : null,
    };
  }

  async crearSuscripcion(solicitud: SolicitudDeSuscripcion): Promise<SuscripcionExterna> {
    const planId = await this.asegurarPlan(solicitud.plan, solicitud.periodicidad, solicitud.monto);
    const parametros: Record<string, string> = { planId, customerId: solicitud.clienteExternoId };
    if (solicitud.inicio !== null) {
      // Es un día (yyyy-mm-dd) y Flow lo lee en hora de Chile: el día chileno
      // del instante, no el de UTC.
      parametros.subscription_start = diaChileno(solicitud.inicio);
    }
    const respuesta = await this.pedir(() => this.flow.post('subscription/create', parametros));
    return suscripcionDeFlow(respuesta, 'subscription/create');
  }

  /**
   * LA QUE YA EXISTE EN FLOW (`customer/getSubscriptions`), de a cien por
   * página. Cuenta la del mismo plan de Flow (el id lleva plan, periodicidad y
   * monto) que no esté cancelada (`status` 4) ni cancelándose al fin del
   * período. Si la lista no trae el plan de una, se pregunta por ella. Se
   * devuelve leída con `subscription/get`, con sus importes.
   */
  async suscripcionVivaDelCliente(solicitud: SolicitudDeSuscripcion): Promise<SuscripcionExterna | null> {
    const planId = idDelPlanEnFlow(solicitud.plan, solicitud.periodicidad, solicitud.monto);
    const porPagina = 100;
    for (let desde = 0; desde < 1_000; desde += porPagina) {
      const pagina = await this.pedir(() =>
        this.flow.get('customer/getSubscriptions', { customerId: solicitud.clienteExternoId, start: desde, limit: porPagina }),
      );
      const suscripciones = Array.isArray(pagina.data) ? (pagina.data as Objeto[]) : [];
      for (const item of suscripciones) {
        const id = texto(item, 'subscriptionId');
        const suPlan = texto(item, 'planId');
        if (id === null || (suPlan !== null && suPlan !== planId) || numero(item, 'status') === 4) {
          continue;
        }
        const completa = await this.pedir(() => this.flow.get('subscription/get', { subscriptionId: id }));
        if ((suPlan ?? texto(completa, 'planId')) !== planId) {
          continue;
        }
        const externa = suscripcionDeFlow(completa, 'subscription/get');
        if (!externa.terminada && !externa.cancelaAlFinDelPeriodo) {
          return externa;
        }
      }
      if (numero(pagina, 'hasMore') !== 1) {
        break;
      }
    }
    return null;
  }

  async consultarSuscripcion(suscripcionExternaId: string): Promise<SuscripcionExterna> {
    const respuesta = await this.pedir(() =>
      this.flow.get('subscription/get', { subscriptionId: suscripcionExternaId }),
    );
    return suscripcionDeFlow(respuesta, 'subscription/get');
  }

  async consultarPago(token: string): Promise<PagoNotificado> {
    let respuesta: Objeto;
    try {
      respuesta = await this.flow.get('payment/getStatus', { token });
    } catch (error) {
      if (error instanceof ErrorDeFlow && error.esRechazo) {
        throw new PagoNoEncontradoException();
      }
      throw comoFallaDeLaPasarela(error);
    }
    return {
      ordenDePago: exigirTexto(respuesta, 'flowOrder', 'payment/getStatus'),
      estado: ESTADO_DEL_PAGO[numero(respuesta, 'status') ?? -1] ?? 'pendiente',
    };
  }

  async cancelarAlFinDelPeriodo(suscripcionExternaId: string): Promise<SuscripcionExterna> {
    const respuesta = await this.pedir(() =>
      this.flow.post('subscription/cancel', { subscriptionId: suscripcionExternaId, at_period_end: 1 }),
    );
    return suscripcionDeFlow(respuesta, 'subscription/cancel');
  }

  /**
   * CARGA AL INSTANTE (`customer/charge`).
   *
   * Un 401 es que Flow dijo que no: `pagado: false`. La misma referencia ya
   * pagada cuenta como pagada: así un reintento no cobra dos veces. Otro 400 o
   * una caída no dicen nada de la tarjeta, y lanzan: no se sabe si se cobró.
   */
  async cobrarAlInstante(cargo: CargoAlInstante): Promise<ResultadoDelCargo> {
    let respuesta: Objeto;
    try {
      respuesta = await this.flow.post('customer/charge', {
        customerId: cargo.clienteExternoId,
        amount: cargo.monto,
        subject: cargo.asunto,
        commerceOrder: cargo.referencia,
        currency: 'CLP',
      });
    } catch (error) {
      if (error instanceof ErrorDeFlow && error.codigoDeFlow === CODIGO_ORDEN_YA_PAGADA) {
        return { pagado: true, ordenDePago: null };
      }
      if (error instanceof ErrorDeFlow && error.status === 401) {
        return { pagado: false, ordenDePago: null };
      }
      throw comoFallaDeLaPasarela(error);
    }
    return {
      pagado: numero(respuesta, 'status') === ESTADO_PAGADO,
      ordenDePago: texto(respuesta, 'flowOrder'),
    };
  }

  /**
   * LOS ADICIONALES DE LA SUSCRIPCIÓN COMO ÍTEMS DE FLOW: `subscription/get` dice
   * qué tiene, y se agrega, cambia o saca lo necesario. No cobra ni prorratea;
   * afecta lo que viene. Lo que tenga la suscripción y no se pida, sale: es lo que
   * cambia un ítem por otro cuando sube un precio.
   */
  async fijarAdicionales(suscripcionExternaId: string, lineas: LineaDeAdicional[]): Promise<void> {
    const actual = await this.pedir(() => this.flow.get('subscription/get', { subscriptionId: suscripcionExternaId }));
    const enLaSuscripcion = new Map<string, number>();
    for (const item of Array.isArray(actual.items) ? (actual.items as Objeto[]) : []) {
      const itemId = texto(item, 'item_id');
      if (itemId !== null) {
        enLaSuscripcion.set(itemId, numero(item, 'quantity') ?? 0);
      }
    }

    const deseados = new Map<string, number>();
    for (const linea of lineas) {
      if (linea.cantidad > 0) {
        deseados.set(await this.asegurarItem(linea), linea.cantidad);
      }
    }

    for (const itemId of enLaSuscripcion.keys()) {
      if (!deseados.has(itemId)) {
        await this.pedir(() => this.flow.post('subscription/deleteItem', { subscriptionId: suscripcionExternaId, itemId }));
      }
    }
    for (const [itemId, quantity] of deseados) {
      const yaEstaba = enLaSuscripcion.get(itemId);
      if (yaEstaba === undefined) {
        await this.pedir(() => this.flow.post('subscription/addItem', { subscriptionId: suscripcionExternaId, itemId, quantity }));
      } else if (yaEstaba !== quantity) {
        await this.pedir(() => this.flow.post('subscription/updateItem', { subscriptionId: suscripcionExternaId, itemId, quantity }));
      }
    }
  }

  /**
   * COMPROBAR LAS LLAVES SIN COBRARLE A NADIE.
   *
   * `plans/get` es de solo lectura, y con un id que nadie va a crear la
   * respuesta esperada es un rechazo: contra el sandbox, HTTP 401 con código
   * 501 ("el plan no existe"). Que Flow conteste JUSTO ese rechazo quiere decir
   * que la firma llegó bien y lo único que faltaba era el plan. Cualquier otro
   * rechazo es la apiKey o la clave secreta.
   *
   * No crea nada, no cobra nada, y NO devuelve el texto de Flow: ese texto
   * puede venir con la apiKey adentro. Solo el HTTP y el código.
   */
  async comprobarLlaves(): Promise<ComprobacionDeLaPasarela> {
    const ambiente = this.flow.ambiente;
    try {
      await this.flow.get('plans/get', { planId: PLAN_PARA_COMPROBAR });
      return {
        llavesFirman: true,
        ambiente,
        detalle: 'Flow aceptó la firma y contestó bien.',
      };
    } catch (error) {
      if (!(error instanceof ErrorDeFlow)) {
        return { llavesFirman: null, ambiente, detalle: 'No pudimos preguntarle a Flow. Intenta de nuevo.' };
      }
      if (error.esRechazo && error.codigoDeFlow === CODIGO_PLAN_QUE_NO_EXISTE) {
        return {
          llavesFirman: true,
          ambiente,
          detalle: 'Flow aceptó la firma: contestó que el plan que le preguntamos no existe, que es lo que tenía que contestar.',
        };
      }
      if (error.esRechazo) {
        return {
          llavesFirman: false,
          ambiente,
          detalle: `Flow rechazó el llamado (HTTP ${String(error.status)}, código ${error.codigoDeFlow === null ? 'sin código' : String(error.codigoDeFlow)}). Revisa FLOW_API_KEY y FLOW_SECRET_KEY.`,
        };
      }
      return {
        llavesFirman: null,
        ambiente,
        detalle:
          error.status === null
            ? 'Flow no contestó: puede estar caído o el servidor no llega a internet.'
            : `Flow contestó HTTP ${String(error.status)}, que no esperábamos. Intenta de nuevo en unos minutos.`,
      };
    }
  }

  /**
   * UN PLAN DE FLOW POR PLAN NUESTRO, creado la primera vez que hace falta (O3-RF3).
   *
   * Si otro proceso lo creó entre la consulta y la creación, la creación choca
   * y se vuelve a consultar: lo que importa es que exista.
   */
  private async asegurarPlan(plan: PlanContratado, periodicidad: Periodicidad, monto: number): Promise<string> {
    const planId = idDelPlanEnFlow(plan, periodicidad, monto);
    if (this.planesListos.has(planId)) {
      return planId;
    }

    let existente = await this.buscarPlan(planId);
    if (existente === null) {
      try {
        existente = await this.flow.post('plans/create', {
          planId,
          name: `${NOMBRE_DEL_PLAN[plan]}${NOMBRE_DEL_PERIODO[periodicidad]}`,
          currency: 'CLP',
          amount: monto,
          interval: INTERVALO[periodicidad],
          interval_count: 1,
          urlCallback: this.enlaces.confirmacionDePago(),
        });
      } catch (error) {
        if (!(error instanceof ErrorDeFlow && error.esRechazo)) {
          throw comoFallaDeLaPasarela(error);
        }
        existente = await this.buscarPlan(planId);
        if (existente === null) {
          throw comoFallaDeLaPasarela(error);
        }
      }
    }

    if (numero(existente, 'status') === 0) {
      throw new PasarelaNoRespondeException(`El plan ${planId} está eliminado en Flow: no se puede suscribir a nadie.`);
    }
    const aviso = texto(existente, 'urlCallback');
    if (aviso !== null && aviso !== this.enlaces.confirmacionDePago()) {
      this.logger.warn(
        `El plan ${planId} de Flow avisa los pagos a ${aviso} y no a ${this.enlaces.confirmacionDePago()}. ` +
          'Esos avisos no van a llegar acá: los recoge la sincronización diaria.',
      );
    }
    this.planesListos.add(planId);
    return planId;
  }

  /** Un ítem de Flow por tipo y precio, buscado por su nombre y creado si no está. */
  private async asegurarItem(linea: LineaDeAdicional): Promise<string> {
    const nombre = nombreDelItemEnFlow(linea.tipo, linea.precio);
    const listo = this.itemsListos.get(nombre);
    if (listo !== undefined) {
      return listo;
    }
    const lista = await this.pedir(() =>
      this.flow.get('subscription_item/list', { filter: nombre, status: 1, limit: 100 }),
    );
    const encontrado = (Array.isArray(lista.data) ? (lista.data as Objeto[]) : []).find(
      (item) => texto(item, 'name') === nombre,
    );
    const creado =
      encontrado ??
      (await this.pedir(() =>
        this.flow.post('subscription_item/create', { name: nombre, currency: 'CLP', amount: linea.precio }),
      ));
    const itemId = exigirTexto(creado, 'id', 'subscription_item');
    this.itemsListos.set(nombre, itemId);
    return itemId;
  }

  private async buscarPlan(planId: string): Promise<Objeto | null> {
    try {
      return await this.flow.get('plans/get', { planId });
    } catch (error) {
      if (error instanceof ErrorDeFlow && error.esRechazo) {
        return null;
      }
      throw comoFallaDeLaPasarela(error);
    }
  }

  private async pedir(llamado: () => Promise<Objeto>): Promise<Objeto> {
    try {
      return await llamado();
    } catch (error) {
      throw comoFallaDeLaPasarela(error);
    }
  }
}

/** `payment/getStatus`: 1 pendiente de pago, 2 pagada, 3 rechazada, 4 anulada. */
const ESTADO_DEL_PAGO: Readonly<Record<number, PagoNotificado['estado']>> = {
  1: 'pendiente',
  2: 'pagado',
  3: 'rechazado',
  4: 'anulado',
};

function comoFallaDeLaPasarela(error: unknown): PasarelaNoRespondeException {
  if (error instanceof PasarelaNoRespondeException) {
    return error;
  }
  return new PasarelaNoRespondeException(error instanceof Error ? error.message : String(error));
}

/**
 * La suscripción de Flow en palabras de acá (esquema `Subscription`).
 *
 * `status`: 0 inactiva (no iniciada), 1 activa, 2 en trial, 4 cancelada.
 * `morose`: 1 si uno o más importes están vencidos. El 2 ("pendiente de pago,
 * pero no vencido") es lo normal entre que se genera el importe y se cobra, y
 * no se trata como problema.
 */
export function suscripcionDeFlow(respuesta: Objeto, servicio: string): SuscripcionExterna {
  const importes = Array.isArray(respuesta.invoices) ? (respuesta.invoices as unknown[]) : [];
  return {
    id: exigirTexto(respuesta, 'subscriptionId', servicio),
    terminada: numero(respuesta, 'status') === 4,
    cancelaAlFinDelPeriodo: numero(respuesta, 'cancel_at_period_end') === 1,
    morosa: numero(respuesta, 'morose') === 1,
    proximoCobro: fechaDeFlow(respuesta.next_invoice_date),
    cobros: importes.flatMap((importe) => {
      const cobro = cobroDeFlow(importe);
      return cobro === null ? [] : [cobro];
    }),
  };
}

/**
 * Un importe (`Invoice`) de Flow como cobro.
 *
 * `status`: 0 impago, 1 pagado, 2 anulado. Un impago está "rechazado" si Flow
 * ya intentó cobrarlo: `error` en 1, `attemp_count` mayor que cero o algún
 * intento fallido en `chargeAttemps` (los nombres van con la ortografía de
 * Flow).
 *
 * Un importe sin id o sin período no se puede registrar como pago y se omite.
 */
function cobroDeFlow(valor: unknown): CobroExterno | null {
  if (typeof valor !== 'object' || valor === null) {
    return null;
  }
  const importe = valor as Objeto;
  const id = texto(importe, 'id');
  const desde = fechaDeFlow(importe.period_start);
  const hasta = finDePeriodoDeFlow(importe.period_end);
  if (id === null || desde === null || hasta === null) {
    return null;
  }

  const status = numero(importe, 'status');
  const estado = status === 1 ? 'pagado' : status === 2 ? 'anulado' : 'impago';
  const intentosFallidos = Array.isArray(importe.chargeAttemps) ? importe.chargeAttemps.length : 0;
  const pago = typeof importe.payment === 'object' && importe.payment !== null ? (importe.payment as Objeto) : null;

  return {
    referencia: `importe-${id}`,
    estado,
    rechazado:
      estado === 'impago' &&
      (numero(importe, 'error') === 1 || (numero(importe, 'attemp_count') ?? 0) > 0 || intentosFallidos > 0),
    monto: Math.round(numero(importe, 'amount') ?? 0),
    periodoDesde: desde,
    periodoHasta: hasta,
    ordenDePago: pago === null ? null : texto(pago, 'flowOrder'),
  };
}

function texto(objeto: Objeto, campo: string): string | null {
  const valor = objeto[campo];
  if (typeof valor === 'string' && valor !== '') {
    return valor;
  }
  if (typeof valor === 'number' && Number.isFinite(valor)) {
    return String(valor);
  }
  return null;
}

function numero(objeto: Objeto, campo: string): number | null {
  const valor = objeto[campo];
  if (typeof valor === 'number' && Number.isFinite(valor)) {
    return valor;
  }
  if (typeof valor === 'string' && valor.trim() !== '' && Number.isFinite(Number(valor))) {
    return Number(valor);
  }
  return null;
}

function exigirTexto(objeto: Objeto, campo: string, servicio: string): string {
  const valor = texto(objeto, campo);
  if (valor === null) {
    throw new PasarelaNoRespondeException(`Flow ${servicio} no devolvió "${campo}".`);
  }
  return valor;
}
