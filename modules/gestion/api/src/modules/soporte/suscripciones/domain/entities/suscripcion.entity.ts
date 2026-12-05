import { AggregateRoot } from '@shared/domain/aggregate-root';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { CobroAnualPorVenir } from '../events/cobro-anual-por-venir.event';
import { CobroDelPlanRechazado } from '../events/cobro-del-plan-rechazado.event';
import { EstadoSuscripcion } from '../value-objects/estado-suscripcion.vo';
import { Periodicidad, PlanContratado, ProveedorDeCobro, Tarjeta } from '../value-objects/plan-contratado';
import { SuscripcionNoVigenteException, SuscripcionYaVigenteException } from '../../suscripciones.exceptions';

export interface SuscripcionProps {
  negocioId: string;
  proveedor: ProveedorDeCobro;
  plan: PlanContratado;
  /** Cada cuánto cobra: todos los meses, o una vez al año. */
  periodicidad: Periodicidad;
  estado: EstadoSuscripcion;
  /** El cliente en la pasarela (en Flow, `customerId`). Lo crea el primer pago. */
  clienteExternoId: string | null;
  /** La suscripción en la pasarela (en Flow, `subscriptionId`). */
  suscripcionExternaId: string | null;
  tarjeta: Tarjeta | null;
  proximoCobro: Date | null;
  /**
   * El origen del front desde donde se pidió pagar (`https://higestio.com`,
   * `https://elsol.higestio.com`...). A ese se devuelve al navegador, porque
   * ahí vive su sesión. Lo valida la infraestructura contra su lista antes de
   * guardarlo y otra vez antes de usarlo: para el dominio es un dato opaco.
   */
  origenDeVuelta: string | null;
  /**
   * LA INSCRIPCIÓN DE TARJETA QUE TODAVÍA NO SE RESOLVIÓ: el token con que la
   * pasarela la reconoce y cuándo se pidió. Se anota al mandar al navegador a
   * inscribir (pagar o cambiar la tarjeta) y se borra cuando se resuelve.
   *
   * Existe porque la vuelta del navegador puede no llegar: cerró la pestaña, se
   * cortó la red. La tarjeta queda inscrita en la pasarela y acá nadie se
   * entera. Con el token guardado, la revisión de inscripciones le pregunta a
   * la pasarela cómo terminó, que es lo mismo que habría hecho la vuelta.
   */
  inscripcionEnCurso: InscripcionEnCurso | null;
  /**
   * HASTA CUÁNDO VA EL MES GRATIS DEL PLAN ANUAL, si ya se le dio: el día de su
   * primer cobro. Se da UNA SOLA VEZ por negocio, y la fila se reutiliza, así
   * que cancelar y volver a contratar no regala otro. Se anota antes de pedirle
   * nada a nadie: si lo que sigue falla y se reintenta, la fecha es la misma.
   */
  mesGratisHasta: Date | null;
  /**
   * El cobro anual que ya se le avisó al dueño: su fecha. Con esto el aviso de
   * "se viene el cobro del año" sale una vez por cobro, aunque la
   * sincronización diaria vuelva a leer la misma fecha toda la semana.
   */
  avisoDeRenovacionPara: Date | null;
  creadaEl: Date;
  actualizadaEl: Date;
  canceladaEl: Date | null;
}

/** Cuántos días antes del cobro anual se le avisa al dueño. */
export const DIAS_DE_AVISO_DEL_COBRO_ANUAL = 7;

const MS_POR_DIA = 24 * 60 * 60 * 1000;

export interface InscripcionEnCurso {
  token: string;
  pedidaEl: Date;
}

/**
 * Lo que la pasarela dice de la suscripción, en palabras de acá.
 *
 * El agregado no conoce a Flow: el adaptador traduce sus números de estado a
 * esto, y la regla de qué significa cada combinación vive en un solo lugar
 * (`aplicarEstadoDeLaPasarela`).
 */
export interface EstadoEnLaPasarela {
  /** La pasarela la dio por terminada: no va a cobrar nunca más. */
  terminada: boolean;
  /** Se pidió cancelar al final del período: el siguiente ya no se cobra. */
  cancelaAlFinDelPeriodo: boolean;
  /** Hay un cobro que la tarjeta rechazó y sigue impago. */
  conCobroRechazado: boolean;
  proximoCobro: Date | null;
  /**
   * EL COBRO QUE LA TARJETA RECHAZÓ, con lo que la pasarela cuente de él. Es
   * para el aviso al dueño, así que puede faltar: sin detalle igual se avisa.
   */
  cobroRechazado?: CobroRechazadoEnLaPasarela | null;
}

export interface CobroRechazadoEnLaPasarela {
  referencia: string;
  monto: number;
  /** Hasta cuándo cubre lo que ya está pagado (el último cobro que sí salió). */
  cubiertoHasta: Date | null;
}

/**
 * EL COBRO CON TARJETA DE UN NEGOCIO, todos los meses o una vez al año.
 *
 * Una por negocio, y se reutiliza: el que cancela y después vuelve a pagar
 * sigue siendo el mismo cliente en la pasarela, con la misma fila. Lo que se
 * pagó de verdad no vive acá sino en la tabla de pagos, que es la que corre el
 * `pagadoHasta`; esto es solo el estado del cobro automático.
 *
 * LA PASARELA MANDA. Esta fila es lo que sabemos de lo que Flow está haciendo,
 * y cada vez que Flow nos cuenta algo (la vuelta de la inscripción, un pago
 * notificado, la sincronización diaria) el estado se vuelve a calcular desde
 * lo que Flow dice, no desde lo que creíamos.
 */
export class Suscripcion extends AggregateRoot<SuscripcionProps> {
  private constructor(props: SuscripcionProps, id?: UniqueEntityId) {
    super(props, id);
  }

  /** El primer "pagar con tarjeta" del negocio. Nace pendiente de inscribir la tarjeta. */
  static iniciar(
    args: { negocioId: string; proveedor: ProveedorDeCobro; plan: PlanContratado; periodicidad: Periodicidad },
    ahora: Date,
  ): Suscripcion {
    return new Suscripcion({
      negocioId: args.negocioId,
      proveedor: args.proveedor,
      plan: args.plan,
      periodicidad: args.periodicidad,
      estado: EstadoSuscripcion.PENDIENTE,
      clienteExternoId: null,
      suscripcionExternaId: null,
      tarjeta: null,
      proximoCobro: null,
      origenDeVuelta: null,
      inscripcionEnCurso: null,
      mesGratisHasta: null,
      avisoDeRenovacionPara: null,
      creadaEl: ahora,
      actualizadaEl: ahora,
      canceladaEl: null,
    });
  }

  static desdePersistencia(props: SuscripcionProps, id: UniqueEntityId): Suscripcion {
    return new Suscripcion(props, id);
  }

  /**
   * VOLVER A PEDIR PAGAR: el que quedó a medias, o el que canceló.
   *
   * Con una suscripción cobrando NO se puede: contratar otra encima le cobraría
   * dos veces el mes a la misma tarjeta. Para eso está cambiar la tarjeta.
   *
   * Si cambió la pasarela (una fila simulada de desarrollo contra Flow de
   * verdad), el cliente de la anterior no existe en la nueva y se olvida.
   */
  contratarDeNuevo(
    args: { proveedor: ProveedorDeCobro; plan: PlanContratado; periodicidad: Periodicidad },
    ahora: Date,
  ): void {
    if (this.props.estado.estaCobrando()) {
      throw new SuscripcionYaVigenteException();
    }
    if (args.proveedor !== this.props.proveedor) {
      this.props.clienteExternoId = null;
      this.props.tarjeta = null;
    }
    this.props.proveedor = args.proveedor;
    this.props.plan = args.plan;
    this.props.periodicidad = args.periodicidad;
    this.props.estado = EstadoSuscripcion.PENDIENTE;
    this.props.suscripcionExternaId = null;
    this.props.proximoCobro = null;
    this.props.inscripcionEnCurso = null;
    this.props.canceladaEl = null;
    this.props.actualizadaEl = ahora;
  }

  /** Cambiar la tarjeta o cancelar exigen que la pasarela esté cobrando. */
  exigirQueEsteCobrando(): void {
    if (!this.props.estado.estaCobrando()) {
      throw new SuscripcionNoVigenteException();
    }
  }

  /** Cada vez que se manda a inscribir la tarjeta se anota desde dónde: la vuelta va ahí. */
  recordarOrigenDeVuelta(origen: string | null, ahora: Date): void {
    this.props.origenDeVuelta = origen;
    this.props.actualizadaEl = ahora;
  }

  /** Se mandó al navegador a inscribir la tarjeta con este token. Reemplaza a la anterior. */
  anotarInscripcionEnCurso(token: string, ahora: Date): void {
    this.props.inscripcionEnCurso = { token, pedidaEl: ahora };
    this.props.actualizadaEl = ahora;
  }

  /**
   * La inscripción de ese token se resolvió (por la vuelta o por la revisión).
   * Si ya hay otra más nueva en curso, esa sigue: un token viejo no la borra.
   */
  resolverInscripcion(token: string, ahora: Date): void {
    if (this.props.inscripcionEnCurso?.token !== token) {
      return;
    }
    this.props.inscripcionEnCurso = null;
    this.props.actualizadaEl = ahora;
  }

  asignarClienteExterno(clienteExternoId: string, ahora: Date): void {
    this.props.clienteExternoId = clienteExternoId;
    this.props.actualizadaEl = ahora;
  }

  /**
   * Si la vuelta de la inscripción tiene que crear la suscripción en la
   * pasarela. Si ya está creada, la vuelta es de un cambio de tarjeta (o la
   * misma vuelta repetida) y NO se crea otra: serían dos cobros al mes.
   */
  necesitaSuscripcionExterna(): boolean {
    return this.props.estado.esPendiente() && this.props.suscripcionExternaId === null;
  }

  /**
   * EL MES GRATIS DEL PLAN ANUAL, anotado: el primer cobro es `hasta`.
   *
   * Solo al anual, y solo una vez. Devuelve si lo anotó; si ya tenía uno (de
   * esta misma inscripción o de una anterior), no lo mueve.
   */
  darMesGratis(hasta: Date, ahora: Date): boolean {
    if (this.props.periodicidad !== 'anual' || this.props.mesGratisHasta !== null) {
      return false;
    }
    this.props.mesGratisHasta = new Date(hasta.getTime());
    this.props.actualizadaEl = ahora;
    return true;
  }

  registrarTarjeta(tarjeta: Tarjeta, ahora: Date): void {
    this.props.tarjeta = { marca: tarjeta.marca, ultimos4: tarjeta.ultimos4 };
    this.props.actualizadaEl = ahora;
  }

  /** La pasarela ya creó la suscripción: desde acá cobra sola cada período. */
  vincular(suscripcionExternaId: string, ahora: Date): void {
    this.props.suscripcionExternaId = suscripcionExternaId;
    this.props.estado = EstadoSuscripcion.ACTIVA;
    this.props.actualizadaEl = ahora;
  }

  /**
   * LO QUE DICE LA PASARELA, APLICADO.
   *
   * El orden importa: una suscripción cancelada no está "con problemas" aunque
   * le quede un cobro rechazado, porque ya no se le va a cobrar el período
   * siguiente; y un cobro rechazado le gana a "activa", porque es justo lo que
   * el comerciante tiene que saber (O3-CA3).
   *
   * Sin suscripción en la pasarela no hay nada que aplicar: la pendiente sigue
   * pendiente.
   *
   * UN AVISO POR RECHAZO: `suscripcion.cobro_rechazado` se registra solo cuando
   * el estado ENTRA en `con_problemas`. La sincronización diaria vuelve a leer
   * el mismo rechazo mañana y no avisa de nuevo, porque el estado ya era ese.
   */
  aplicarEstadoDeLaPasarela(estado: EstadoEnLaPasarela, ahora: Date): void {
    if (this.props.suscripcionExternaId === null) {
      return;
    }
    if (estado.terminada || estado.cancelaAlFinDelPeriodo) {
      this.props.estado = EstadoSuscripcion.CANCELADA;
      this.props.canceladaEl = this.props.canceladaEl ?? ahora;
      this.props.proximoCobro = null;
    } else {
      const rechazoNuevo = estado.conCobroRechazado && !this.props.estado.tieneProblemas();
      this.props.estado = estado.conCobroRechazado ? EstadoSuscripcion.CON_PROBLEMAS : EstadoSuscripcion.ACTIVA;
      this.props.canceladaEl = null;
      this.props.proximoCobro = estado.proximoCobro;
      if (rechazoNuevo) {
        this.record(
          new CobroDelPlanRechazado(
            this.id.toString(),
            ahora,
            this.props.negocioId,
            this.props.plan,
            estado.cobroRechazado?.referencia ?? null,
            estado.cobroRechazado?.monto ?? null,
            this.props.tarjeta?.ultimos4 ?? null,
            estado.cobroRechazado?.cubiertoHasta ?? null,
            this.props.periodicidad,
          ),
        );
      }
    }
    this.props.actualizadaEl = ahora;
  }

  /**
   * EL COBRO MENSUAL DE LOS ADICIONALES SE RECHAZÓ TRES VECES: se le avisa al
   * dueño, una vez, con la referencia de ese cobro.
   */
  avisarCobroDeAdicionalesRechazado(referencia: string, monto: number, ahora: Date): void {
    this.record(
      new CobroDelPlanRechazado(
        this.id.toString(),
        ahora,
        this.props.negocioId,
        this.props.plan,
        referencia,
        monto,
        this.props.tarjeta?.ultimos4 ?? null,
        null,
        'mensual',
        'adicionales',
      ),
    );
  }

  /**
   * SE VIENE EL COBRO DEL AÑO: si faltan siete días o menos para que la
   * pasarela cobre el plan anual, se registra el aviso para el dueño. Una vez
   * por cobro: la fecha avisada queda anotada. Devuelve si avisó.
   *
   * Solo con la suscripción activa: la que tiene un cobro rechazado ya recibe
   * su propio aviso, y la cancelada no se va a cobrar. El mensual no se avisa:
   * se cobra todos los meses y el monto es el de siempre.
   */
  avisarCobroAnualSiToca(monto: number, ahora: Date): boolean {
    const cobro = this.props.proximoCobro;
    if (this.props.periodicidad !== 'anual' || this.props.estado.codigo !== 'activa' || cobro === null) {
      return false;
    }
    const falta = cobro.getTime() - ahora.getTime();
    if (falta <= 0 || falta > DIAS_DE_AVISO_DEL_COBRO_ANUAL * MS_POR_DIA) {
      return false;
    }
    if (this.props.avisoDeRenovacionPara?.getTime() === cobro.getTime()) {
      return false;
    }
    this.props.avisoDeRenovacionPara = new Date(cobro.getTime());
    this.props.actualizadaEl = ahora;
    const mesGratis = this.props.mesGratisHasta;
    this.record(
      new CobroAnualPorVenir(
        this.id.toString(),
        ahora,
        this.props.negocioId,
        this.props.plan,
        monto,
        new Date(cobro.getTime()),
        this.props.tarjeta?.ultimos4 ?? null,
        // Mientras corre el mes gratis, el cobro que viene es el primero.
        mesGratis !== null && mesGratis.getTime() > ahora.getTime(),
      ),
    );
    return true;
  }

  /**
   * CANCELAR AL FINAL DEL PERÍODO (O3-RF8).
   *
   * Solo se cancela lo que se está cobrando. El plan no se corta acá: sigue
   * hasta el `pagadoHasta` que ya se pagó, y después aplica la prueba vencida.
   */
  cancelar(ahora: Date): void {
    this.exigirQueEsteCobrando();
    this.props.estado = EstadoSuscripcion.CANCELADA;
    this.props.canceladaEl = ahora;
    this.props.proximoCobro = null;
    this.props.actualizadaEl = ahora;
  }

  // ── Getters ──────────────────────────────────────────────────────────────

  get negocioId(): string {
    return this.props.negocioId;
  }

  get proveedor(): ProveedorDeCobro {
    return this.props.proveedor;
  }

  get plan(): PlanContratado {
    return this.props.plan;
  }

  get periodicidad(): Periodicidad {
    return this.props.periodicidad;
  }

  get estado(): EstadoSuscripcion {
    return this.props.estado;
  }

  get clienteExternoId(): string | null {
    return this.props.clienteExternoId;
  }

  get suscripcionExternaId(): string | null {
    return this.props.suscripcionExternaId;
  }

  get tarjeta(): Tarjeta | null {
    return this.props.tarjeta;
  }

  get proximoCobro(): Date | null {
    return this.props.proximoCobro;
  }

  get origenDeVuelta(): string | null {
    return this.props.origenDeVuelta;
  }

  get inscripcionEnCurso(): InscripcionEnCurso | null {
    return this.props.inscripcionEnCurso;
  }

  get mesGratisHasta(): Date | null {
    return this.props.mesGratisHasta;
  }

  get avisoDeRenovacionPara(): Date | null {
    return this.props.avisoDeRenovacionPara;
  }

  get creadaEl(): Date {
    return this.props.creadaEl;
  }

  get actualizadaEl(): Date {
    return this.props.actualizadaEl;
  }

  get canceladaEl(): Date | null {
    return this.props.canceladaEl;
  }
}
