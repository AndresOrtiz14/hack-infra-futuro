import { AggregateRoot } from '@shared/domain/aggregate-root';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { Rut } from '@shared/domain/value-objects/rut.vo';
import { Dominio } from './dominio.entity';
import { EstadoTenant } from '../value-objects/estado-tenant.vo';
import { Plan } from '../value-objects/plan.vo';
import { Adicionales, SIN_ADICIONALES, adicionalesValidos } from '../value-objects/adicionales';
import { Rubro } from '../value-objects/rubro.vo';
import { Subdominio } from '../value-objects/subdominio.vo';
import { TenantCreado } from '../events/tenant-creado.event';
import { TrialVencido } from '../events/trial-vencido.event';
import { RubroCambiado } from '../events/rubro-cambiado.event';
import { PlanPorVencer } from '../events/plan-por-vencer.event';
import { diasDeCalendarioEntre } from '../vigencia-del-plan';
import { NombreTenantVacioException, DominioDuplicadoException, TenantYaSuspendidoException, TenantNoEstaEnTrialException, TrialTodaviaVigenteException, TenantNoEstaSuspendidoException, PruebaNoSeExtiendeException } from '../../tenancy.exceptions';
import { AdicionalesInvalidosException, TerminosNoAceptadosException } from '../../tenancy.exceptions';

export interface TenantProps {
  nombre: string;
  subdominio: Subdominio;
  rut: Rut | null;
  rubro: Rubro;
  plan: Plan;
  /** Lo que sumó al plan. Opcional para no obligar a cada doble de test a nombrarlo. */
  adicionales?: Adicionales;
  /**
   * Lo que queda cuando baje lo que se compró, y desde cuándo. Se programa al
   * sacar adicionales: duran hasta el fin de lo pagado (08-11-2026).
   */
  adicionalesProximos?: Adicionales | null;
  adicionalesBajanEl?: Date | null;
  estado: EstadoTenant;
  trialHasta: Date | null;
  /**
   * Hasta cuándo cubre lo pagado. `null` NO es vencido: es un negocio que
   * nunca pagó por acá, y si está activo no vence nunca (D6, don Claudio).
   * Opcional para no obligar a cada doble de test a nombrarlo.
   */
  pagadoHasta?: Date | null;
  /** El último aviso de vencimiento que salió (7, 3, 1 o 0 días); `null` = ninguno. */
  ultimoUmbralAvisado?: number | null;
  /** A qué estado vuelve al quitarle la suspensión; `null` si no está suspendido. */
  estadoAntesDeSuspender?: EstadoTenant | null;
  dominios: Dominio[];
  /** Qué términos aceptó al registrarse. Ausente o `null` en los negocios de antes de pedirlos. */
  terminos?: TerminosAceptados | null;
}

/** La constancia de qué versión de los términos se aceptó, y cuándo. */
export interface TerminosAceptados {
  version: string;
  aceptadosEl: Date;
}

export interface CrearTenantArgs {
  nombre: string;
  subdominio: Subdominio;
  rubro: Rubro;
  /**
   * Hostname completo del dominio principal (ej. 'empresa.higestio.com').
   * Lo arma la capa de aplicación (subdominio + dominio base de la
   * plataforma); el dominio no conoce el dominio base.
   */
  hostnamePrincipal: string;
  rut?: Rut | null;
  plan?: Plan;
}

/**
 * Agregado raíz: una pyme cliente de Gestio (el "Cliente" de la referencia
 * django-tenants). Nace en trial de 30 días con su dominio principal; el
 * trial vencido pasa a solo lectura y NUNCA borra datos (RN-10).
 *
 * La unicidad del subdominio entre tenants la garantiza el repositorio
 * (`TenantRepository.existeSubdominio`, RN-04), no este agregado.
 */
export class Tenant extends AggregateRoot<TenantProps> {
  static readonly DIAS_TRIAL = 30;
  /** A cuántos días de vencer se avisa, del primero al último (O2-RF8). */
  static readonly UMBRALES_DE_AVISO = [7, 3, 1, 0] as const;
  /** Hasta cuántos días después de pasar a modo consulta se le avisa todavía (#159). */
  private static readonly DIAS_PARA_AVISAR_LA_CONSULTA = 7;
  private static readonly MS_POR_DIA = 24 * 60 * 60 * 1000;

  private constructor(props: TenantProps, id?: UniqueEntityId) {
    super(props, id);
  }

  /** RN-01, RN-05, RN-06: nace en trial de 30 días con su dominio principal. */
  static crear(args: CrearTenantArgs, hoy: Date): Tenant {
    const nombre = (args.nombre ?? '').trim();
    if (nombre === '') {
      throw new NombreTenantVacioException();
    }
    const trialHasta = new Date(hoy.getTime() + Tenant.DIAS_TRIAL * Tenant.MS_POR_DIA);
    const tenant = new Tenant({
      nombre,
      subdominio: args.subdominio,
      rut: args.rut ?? null,
      rubro: args.rubro,
      plan: args.plan ?? Plan.INICIO,
      estado: EstadoTenant.TRIAL,
      trialHasta,
      dominios: [Dominio.crear(args.hostnamePrincipal, true)],
    });
    tenant.record(
      new TenantCreado(
        tenant.id.toString(),
        nombre,
        args.subdominio.valor,
        args.rubro.codigo,
        trialHasta,
      ),
    );
    return tenant;
  }

  static desdePersistencia(props: TenantProps, id: UniqueEntityId): Tenant {
    return new Tenant(props, id);
  }

  // ── Transiciones de estado ────────────────────────────────────────────────

  /**
   * RN-08: contratar (o reactivar) un plan pone al tenant activo, venga de
   * trial, solo lectura o suspensión. El trial deja de correr.
   */
  /**
   * Si todavía está en los días de prueba.
   *
   * Compara por VALOR y no por referencia. Un tenant recién leído de la base
   * trae un `EstadoTenant` nuevo, así que `estado === EstadoTenant.TRIAL` da
   * falso siempre, aunque el estado sea exactamente ese. En memoria funciona,
   * porque es el mismo objeto, y esa es justamente la trampa: el test unitario
   * pasa y en producción no anda nada.
   */
  estaEnPrueba(): boolean {
    return this.props.estado.equals(EstadoTenant.TRIAL);
  }

  /**
   * SE LE TERMINÓ LA PRUEBA Y NO HA ELEGIDO PLAN: el único a quien le
   * corresponde el aviso "Se terminó tu prueba gratis".
   *
   * Se pregunta al momento de avisar y al momento de mostrar el aviso, no al
   * vencer: entre una cosa y otra la plataforma puede activarlo a mano o
   * entrar un pago, y a un negocio que paga no se le dice que se le acabó la
   * prueba (pasó con sanandres, activado a mano días después de vencer).
   *
   * En modo consulta y sin `pagadoHasta` es justamente "venció la prueba": un
   * activo sin fecha de pago no vence nunca (D6), así que no llega acá por
   * otro camino. Es la misma regla con que `extenderPrueba` reconoce al que
   * quedó en modo consulta por la prueba.
   */
  quedoSinPlanPorLaPrueba(): boolean {
    return this.props.estado.esSoloLectura() && this.pagadoHasta === null;
  }

  /**
   * CAMBIAR DE PLAN SIN SALIR DE LA PRUEBA.
   *
   * `activarPlan` es contratar: pone el negocio activo y termina el trial. Esto
   * es otra cosa: el que está probando quiere ver cómo funciona el plan de más
   * arriba antes de decidir, y hacerlo no puede costarle los días que le
   * quedaban ni ponerlo a pagar sin haber dicho que sí.
   *
   * Quién puede hacerlo (solo en prueba) lo decide `CambiarPlanEnPruebaUseCase`:
   * el agregado no conoce las reglas comerciales.
   */
  cambiarPlanDePrueba(plan: Plan): void {
    this.props.plan = plan;
  }

  activarPlan(plan: Plan): void {
    this.props.plan = plan;
    this.props.estado = EstadoTenant.ACTIVO;
    this.props.trialHasta = null;
  }

  /**
   * RN-09: suspender dos veces no tiene sentido. Se anota de qué estado venía,
   * para volver a ese al reactivar (O4-RF6).
   */
  suspender(): void {
    if (this.props.estado.esSuspendido()) {
      throw new TenantYaSuspendidoException(this.id.toString());
    }
    this.props.estadoAntesDeSuspender = this.props.estado;
    this.props.estado = EstadoTenant.SUSPENDIDO;
  }

  /**
   * QUITAR LA SUSPENSIÓN (O4-RF6): vuelve al estado que tenía al suspenderlo.
   *
   * No se deduce de las fechas, y es a propósito: un negocio en prueba vencida
   * y una activación antigua con su fecha de prueba vieja (don Claudio) se ven
   * iguales por fechas, y confundirlos dejaría sin vender al segundo. Solo si
   * la suspensión es de antes de anotar el estado se deduce: con lo pagado,
   * activo; con prueba, en prueba; sin nada, activo. Si ya no le corresponde
   * vender, lo decide el barrido (o quien reactiva, al tiro).
   */
  reactivar(): void {
    if (!this.props.estado.esSuspendido()) {
      throw new TenantNoEstaSuspendidoException(this.props.estado.codigo);
    }
    const anterior = this.estadoAntesDeSuspender;
    this.props.estado =
      anterior ??
      (this.pagadoHasta !== null
        ? EstadoTenant.ACTIVO
        : this.props.trialHasta !== null
          ? EstadoTenant.TRIAL
          : EstadoTenant.ACTIVO);
    this.props.estadoAntesDeSuspender = null;
  }

  /**
   * EXTENDER LA PRUEBA (O4-RF5): `dias` más desde el mayor entre hoy y el fin
   * de la prueba. Si estaba en modo consulta POR LA PRUEBA, vuelve a probar.
   *
   * No se le extiende la prueba a quien ya pagó alguna vez: sus días se dan
   * registrando un pago (puede ser de $0 con una nota), para que el "pagado
   * hasta" siga siendo la fecha que manda. Ni a uno suspendido: primero se
   * reactiva.
   */
  extenderPrueba(dias: number, hoy: Date): void {
    if (!Number.isInteger(dias) || dias < 1 || dias > 365) {
      throw new PruebaNoSeExtiendeException('los días de prueba van de 1 a 365');
    }
    const estado = this.props.estado;
    const vencidaPorLaPrueba = estado.esSoloLectura() && this.pagadoHasta === null;
    if (!estado.esTrial() && !vencidaPorLaPrueba) {
      throw new PruebaNoSeExtiendeException(
        estado.esSuspendido()
          ? 'el negocio está suspendido; reactívalo primero'
          : estado.esActivo()
            ? 'el negocio ya no está en prueba, está activo'
            : 'el negocio ya pagó alguna vez; para darle días, regístrale un pago (puede ser de $0 con una nota)',
      );
    }
    const finActual = this.props.trialHasta;
    const desde = finActual !== null && finActual.getTime() > hoy.getTime() ? finActual : hoy;
    this.props.trialHasta = new Date(desde.getTime() + dias * Tenant.MS_POR_DIA);
    this.props.estado = EstadoTenant.TRIAL;
    this.props.ultimoUmbralAvisado = null;
  }

  /**
   * LA PRUEBA LLEGA AL MENOS HASTA `hasta`: el mes gratis del plan anual.
   *
   * El dueño dejó la tarjeta para pagar por año y el primer cobro es en un mes;
   * hasta ese día tiene que poder vender. Es la misma prueba, más larga.
   *
   * A diferencia de `extenderPrueba`, esto NO SUMA días: deja la fecha en la
   * mayor de las dos. Repetirlo con la misma fecha no cambia nada, y así la
   * vuelta de la tarjeta y la revisión de inscripciones pueden llegar las dos.
   *
   * Solo para el que nunca activó un plan (en prueba, o en modo consulta por la
   * prueba vencida). Si ya pagó, o está suspendido, no se toca y devuelve
   * `false`: el cobro lo decide la pasarela, no esta fecha.
   */
  cubrirPruebaHasta(hasta: Date): boolean {
    const estado = this.props.estado;
    const vencidaPorLaPrueba = estado.esSoloLectura() && this.pagadoHasta === null;
    if (!estado.esTrial() && !vencidaPorLaPrueba) {
      return false;
    }
    const finActual = this.props.trialHasta;
    if (estado.esTrial() && finActual !== null && finActual.getTime() >= hasta.getTime()) {
      return false;
    }
    this.props.trialHasta =
      finActual !== null && finActual.getTime() > hasta.getTime() ? finActual : new Date(hasta.getTime());
    this.props.estado = EstadoTenant.TRIAL;
    this.props.ultimoUmbralAvisado = null;
    return true;
  }

  /**
   * Cambiar el plan desde la plataforma (O4-RF7), en cualquier estado y sin
   * tocar fechas ni estado. Devuelve si cambió: con el mismo plan no hay nada
   * que ajustar.
   */
  cambiarPlan(plan: Plan): boolean {
    if (this.props.plan.equals(plan)) return false;
    this.props.plan = plan;
    return true;
  }

  /**
   * RN-10: solo un tenant en trial, y solo cuando la fecha ya pasó, cae a
   * solo lectura (el trial NO borra datos). Registra `tenant.trial-vencido`.
   * `hoy` viene por parámetro: el reloj nunca es implícito.
   */
  vencerTrial(hoy: Date): void {
    if (!this.props.estado.esTrial()) {
      throw new TenantNoEstaEnTrialException(this.id.toString(), this.props.estado.codigo);
    }
    const trialHasta = this.props.trialHasta;
    if (trialHasta === null || hoy.getTime() < trialHasta.getTime()) {
      throw new TrialTodaviaVigenteException(this.id.toString(), trialHasta);
    }
    this.props.estado = EstadoTenant.SOLO_LECTURA;
    this.record(new TrialVencido(this.id.toString(), trialHasta));
  }

  /**
   * RN-11: cambiar de rubro registra `tenant.rubro-cambiado` (quien lo
   * consume reaplica el preset en la ConfiguracionTenant). Con el mismo
   * rubro es no-op: no hay cambio ni evento.
   */
  cambiarRubro(rubro: Rubro): void {
    if (this.props.rubro.equals(rubro)) {
      return;
    }
    const anterior = this.props.rubro;
    this.props.rubro = rubro;
    this.record(new RubroCambiado(this.id.toString(), anterior.codigo, rubro.codigo));
  }

  // ── Plan pagado (O2, O3, O4) ─────────────────────────────────────────────

  /**
   * UN PAGO APROBADO CORRE EL "PAGADO HASTA" Y DEJA AL NEGOCIO VENDIENDO.
   *
   * - `pagadoHasta` pasa a `hasta`, pero nunca retrocede: un aviso de pago que
   *   llega tarde y fuera de orden no le puede quitar días a uno más nuevo.
   * - Venga de la prueba o del modo consulta, queda `activo` en el plan
   *   pagado: un pago tardío reactiva solo (O3-RN4). La prueba deja de correr,
   *   igual que al contratar.
   * - La suspensión NO se levanta sola: suspender es una decisión de la
   *   plataforma (O2-RN4). El pago se anota y, al reactivarlo, vuelve activo.
   * - Los avisos de vencimiento vuelven a empezar: la fecha que avisaban cambió.
   */
  registrarPago(plan: Plan, hasta: Date): void {
    const actual = this.pagadoHasta;
    this.props.pagadoHasta = actual !== null && actual.getTime() > hasta.getTime() ? actual : hasta;
    this.props.plan = plan;
    this.props.trialHasta = null;
    this.props.ultimoUmbralAvisado = null;
    if (this.props.estado.esSuspendido()) {
      this.props.estadoAntesDeSuspender = EstadoTenant.ACTIVO;
      return;
    }
    this.props.estado = EstadoTenant.ACTIVO;
  }

  /**
   * EL BARRIDO DIARIO (O2-RF2): pasa a modo consulta al que ya se le acabó la
   * gracia. Devuelve si lo venció.
   *
   * - En prueba: cuando `trialHasta + gracia` ya pasó. Registra
   *   `tenant.trial-vencido`, como siempre.
   * - Activo: cuando `pagadoHasta + gracia` ya pasó. UN ACTIVO SIN
   *   `pagadoHasta` NO VENCE NUNCA (O2-RN1, D6): es don Claudio y toda
   *   activación antigua, aunque tengan una fecha de prueba vieja.
   * - Cualquier otro estado no se toca.
   *
   * No lanza a propósito: el barrido decide con la fila tomada, y si entre la
   * lectura y el lock alguien pagó, la respuesta correcta es "ya no toca", no
   * un error en el log.
   */
  vencerSiCorresponde(hoy: Date, diasDeGracia: number): boolean {
    const gracia = diasDeGracia * Tenant.MS_POR_DIA;
    const yaPaso = (fecha: Date) => hoy.getTime() >= fecha.getTime() + gracia;

    if (this.props.estado.esTrial()) {
      const trialHasta = this.props.trialHasta;
      if (trialHasta === null || !yaPaso(trialHasta)) return false;
      this.props.estado = EstadoTenant.SOLO_LECTURA;
      this.record(new TrialVencido(this.id.toString(), trialHasta));
      return true;
    }
    if (this.props.estado.esActivo()) {
      const pagadoHasta = this.pagadoHasta;
      if (pagadoHasta === null || !yaPaso(pagadoHasta)) return false;
      this.props.estado = EstadoTenant.SOLO_LECTURA;
      return true;
    }
    return false;
  }

  /**
   * EL AVISO DE VENCIMIENTO QUE TOCA HOY Y TODAVÍA NO SALIÓ (O2-RF8), sin
   * anotarlo: 7, 3 o 1 días antes de que venza la prueba o lo pagado, y el día
   * que vence (0). `null` si no toca ninguno.
   *
   * Cada umbral sale una sola vez: si ya salió el de 3, hoy (a 2 días) no toca
   * nada, y mañana toca el de 1. Si el barrido no corrió algún día, no se
   * mandan los atrasados: se manda el que corresponde hoy. Solo avisa al que
   * está en prueba o activo con fecha: don Claudio no recibe avisos (D6).
   *
   * DESPUÉS DE VENCER LO PAGADO, DOS MÁS (29-11-2026, #159), si se pasan los
   * días de `despues`: el día que pasa a solo vender (`-pausa`, el 15) y el
   * día que pasa a modo consulta (`-consulta`, el 30). Antes al que pagó y no
   * renovaba no le llegaba nada después del día que vencía. Son umbrales
   * negativos y siguen la misma regla de una sola vez. El de modo consulta
   * sale solo la primera semana: al que quedó en consulta hace meses no se le
   * avisa ahora de algo viejo.
   */
  umbralDeAvisoPendiente(hoy: Date, despues?: { pausa: number; consulta: number }): number | null {
    const umbrales = this.umbralesDeAviso(despues);
    if (umbrales.length === 0) return null;
    const vence = this.props.estado.esTrial() ? this.props.trialHasta : this.pagadoHasta;
    if (vence === null) return null;
    const dias = diasDeCalendarioEntre(hoy, vence);
    const consultaVieja =
      this.props.estado.esSoloLectura() &&
      despues !== undefined &&
      dias < -(despues.consulta + Tenant.DIAS_PARA_AVISAR_LA_CONSULTA);
    if (consultaVieja) return null;
    const umbral = [...umbrales].reverse().find((u) => dias <= u);
    if (umbral === undefined) return null;
    const ultimo = this.ultimoUmbralAvisado;
    return ultimo !== null && umbral >= ultimo ? null : umbral;
  }

  /** Los umbrales que corren para este negocio, del primero al último. */
  private umbralesDeAviso(despues?: { pausa: number; consulta: number }): number[] {
    if (this.props.estado.esTrial()) return this.props.trialHasta === null ? [] : [...Tenant.UMBRALES_DE_AVISO];
    const pago = this.pagadoHasta !== null;
    if (this.props.estado.esActivo() && pago) {
      const conPausa = despues !== undefined && despues.pausa > 0 && despues.pausa < despues.consulta;
      return conPausa ? [...Tenant.UMBRALES_DE_AVISO, -despues.pausa] : [...Tenant.UMBRALES_DE_AVISO];
    }
    if (this.props.estado.esSoloLectura() && pago && despues !== undefined) return [-despues.consulta];
    return [];
  }

  /**
   * Anota que salió el aviso que tocaba hoy y registra `tenant.plan-por-vencer`
   * con lo que dice y a quiénes va. Devuelve el umbral anotado, o `null` si no
   * tocaba ninguno (y entonces no registra nada).
   */
  anotarAvisoDeVencimiento(
    hoy: Date,
    aviso: { referenciaId: string; titulo: string; mensaje: string; destinatarios: string[] },
    despues?: { pausa: number; consulta: number },
  ): number | null {
    const umbral = this.umbralDeAvisoPendiente(hoy, despues);
    if (umbral === null) return null;
    this.props.ultimoUmbralAvisado = umbral;
    this.record(
      new PlanPorVencer(
        this.id.toString(),
        umbral,
        aviso.referenciaId,
        aviso.titulo,
        aviso.mensaje,
        [...aviso.destinatarios],
      ),
    );
    return umbral;
  }

  // ── Dominios ─────────────────────────────────────────────────────────────

  /**
   * RN-06, RN-07: agrega un dominio; el hostname no puede repetirse dentro
   * del tenant. Si `esPrincipal`, el principal anterior pasa a secundario
   * (siempre hay exactamente uno principal).
   */
  /**
   * CAMBIARLE LA DIRECCIÓN AL NEGOCIO.
   *
   * Mueve el subdominio Y el hostname principal, que son la misma cosa dicha
   * en dos lados: el primero es por donde se resuelve la empresa al entrar, y
   * el segundo lo que se le muestra y lo que va en los enlaces de sus correos.
   * Cambiar uno solo deja al negocio contestando por una dirección y
   * mandando a la gente a otra.
   *
   * LO QUE NO SE MUEVE ES EL IDENTIFICADOR, y ese es el punto: todo lo que
   * tiene adentro (productos, stock, ventas, caja, historial) cuelga del id,
   * no del nombre. Por eso renombrar no migra nada, mientras que crear una
   * empresa nueva y copiarle los datos sí, con todo lo que eso se pierde en el
   * camino.
   *
   * LA DIRECCIÓN VIEJA DEJA DE EXISTIR. Quien la tenga guardada va a recibir
   * "no encontramos esa empresa", y los enlaces de correos ya enviados
   * apuntan ahí. Es asumible cuando el negocio todavía no lo usa nadie más que
   * su dueño; en uno andando conviene avisarle antes.
   *
   * La unicidad no se comprueba acá: es del repositorio (RN-04), igual que al
   * crear. El formato y las palabras reservadas ya los validó el VO.
   */
  cambiarSubdominio(nuevo: Subdominio, hostnamePrincipal: string): void {
    if (nuevo.valor === this.props.subdominio.valor) {
      return;
    }
    this.props.subdominio = nuevo;
    const normalizado = Dominio.normalizar(hostnamePrincipal);
    // El principal se reemplaza; los secundarios que el negocio haya agregado
    // (su propio dominio, por ejemplo) se quedan como están: son suyos y no
    // tienen nada que ver con el subdominio de la plataforma.
    this.props.dominios = [
      Dominio.crear(normalizado, true),
      ...this.props.dominios.filter((d) => !d.esPrincipal && d.hostname !== normalizado),
    ];
  }

  agregarDominio(hostname: string, esPrincipal = false): void {
    const normalizado = Dominio.normalizar(hostname);
    if (this.props.dominios.some((d) => d.hostname === normalizado)) {
      throw new DominioDuplicadoException(normalizado);
    }
    if (esPrincipal) {
      this.dominioPrincipal.quitarPrincipal();
    }
    this.props.dominios.push(Dominio.crear(normalizado, esPrincipal));
  }

  get dominioPrincipal(): Dominio {
    // Por construcción siempre existe exactamente uno (RN-06).
    return this.props.dominios.find((d) => d.esPrincipal) as Dominio;
  }

  // ── Términos y condiciones ───────────────────────────────────────────────

  /**
   * Deja constancia de que quien lo registró aceptó los términos: qué versión
   * y cuándo. Sin versión no se acepta: "aceptó algo, no sabemos qué" no le
   * sirve a nadie el día que haya que mostrarlo.
   *
   * Si en producción el alta los exige o no lo decide el caso de uso, igual que
   * la clave del admin: el agregado solo guarda la constancia bien formada.
   */
  aceptarTerminos(version: string, ahora: Date): void {
    const limpia = (version ?? '').trim();
    if (limpia === '') {
      throw new TerminosNoAceptadosException('Falta la versión de los términos que se aceptaron.');
    }
    this.props.terminos = { version: limpia, aceptadosEl: ahora };
  }

  get terminos(): TerminosAceptados | null {
    return this.props.terminos ?? null;
  }

  // ── Getters ──────────────────────────────────────────────────────────────

  get nombre(): string {
    return this.props.nombre;
  }

  get subdominio(): Subdominio {
    return this.props.subdominio;
  }

  get rut(): Rut | null {
    return this.props.rut;
  }

  /**
   * Deja el RUT de la ficha comercial igual al que el negocio declaró.
   *
   * Existe porque el RUT vivía en DOS lugares: acá, donde lo escribe quien da
   * de alta la cuenta, y en los datos del negocio, donde lo corrige el
   * comerciante. Cuando el comerciante lo arregla, la ficha comercial tiene que
   * enterarse: si no, el contrato queda a nombre de un RUT y los documentos a
   * nombre de otro.
   */
  actualizarRut(rut: Rut | null): void {
    this.props.rut = rut;
  }

  get rubro(): Rubro {
    return this.props.rubro;
  }

  get plan(): Plan {
    return this.props.plan;
  }

  get adicionales(): Adicionales {
    return this.props.adicionales ?? SIN_ADICIONALES;
  }

  /**
   * LO QUE EL NEGOCIO TIENE CONTRATADO EN ESA FECHA. No depende de un cron: si
   * la baja programada ya llegó, lo vigente es lo que quedaba.
   */
  adicionalesEl(fecha: Date): Adicionales {
    const bajanEl = this.props.adicionalesBajanEl ?? null;
    const proximos = this.props.adicionalesProximos ?? null;
    return bajanEl !== null && proximos !== null && fecha.getTime() >= bajanEl.getTime() ? proximos : this.adicionales;
  }

  /** La baja que todavía no llega en esa fecha, o `null` si no hay ninguna. */
  bajaDeAdicionalesPendienteEl(fecha: Date): { proximos: Adicionales; bajanEl: Date } | null {
    const bajanEl = this.props.adicionalesBajanEl ?? null;
    const proximos = this.props.adicionalesProximos ?? null;
    return bajanEl !== null && proximos !== null && fecha.getTime() < bajanEl.getTime() ? { proximos, bajanEl } : null;
  }

  /**
   * Deja estos adicionales desde ya y borra lo programado: una compra posterior
   * reemplaza la baja que hubiera. Lanza si alguna cantidad no sirve.
   */
  definirAdicionales(adicionales: Adicionales): void {
    if (!adicionalesValidos(adicionales)) {
      throw new AdicionalesInvalidosException();
    }
    this.props.adicionales = { ...adicionales };
    this.props.adicionalesProximos = null;
    this.props.adicionalesBajanEl = null;
  }

  /**
   * SACAR ADICIONALES: lo que hay sigue hasta `bajanEl`, y desde ahí queda
   * `proximos`. Lo vigente a `ahora` se asienta primero, por si una baja
   * anterior ya había llegado.
   */
  programarBajaDeAdicionales(proximos: Adicionales, bajanEl: Date, ahora: Date): void {
    if (!adicionalesValidos(proximos)) {
      throw new AdicionalesInvalidosException();
    }
    this.props.adicionales = { ...this.adicionalesEl(ahora) };
    this.props.adicionalesProximos = { ...proximos };
    this.props.adicionalesBajanEl = bajanEl;
  }

  get adicionalesProximos(): Adicionales | null {
    return this.props.adicionalesProximos ?? null;
  }

  get adicionalesBajanEl(): Date | null {
    return this.props.adicionalesBajanEl ?? null;
  }

  get estado(): EstadoTenant {
    return this.props.estado;
  }

  get trialHasta(): Date | null {
    return this.props.trialHasta;
  }

  get pagadoHasta(): Date | null {
    return this.props.pagadoHasta ?? null;
  }

  get ultimoUmbralAvisado(): number | null {
    return this.props.ultimoUmbralAvisado ?? null;
  }

  get estadoAntesDeSuspender(): EstadoTenant | null {
    return this.props.estadoAntesDeSuspender ?? null;
  }

  get dominios(): ReadonlyArray<Dominio> {
    return this.props.dominios;
  }
}
