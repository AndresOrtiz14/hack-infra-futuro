import { randomUUID } from 'node:crypto';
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
} from '../../application/ports/pasarela-de-cobro.port';
import { Periodicidad, PlanContratado, Tarjeta } from '../../domain/value-objects/plan-contratado';
import { PagoNoEncontradoException, PasarelaNoRespondeException } from '../../suscripciones.exceptions';
import { EnlacesDeCobro } from '../configuracion/configuracion-de-pasarela';

/** La tarjeta que "inscribe" la página simulada. */
const TARJETA_SIMULADA: Tarjeta = { marca: 'Visa', ultimos4: '4242' };

interface ClienteSimulado {
  negocioId: string;
  tarjeta: Tarjeta | null;
  /** Lo eligió el que probó en la página: la tarjeta se inscribe pero sus cobros rebotan. */
  cobrosRechazados: boolean;
}

interface InscripcionSimulada {
  suscripcionId: string;
  clienteExternoId: string;
  inscrita: boolean;
}

interface SuscripcionSimulada {
  clienteExternoId: string;
  plan: PlanContratado;
  periodicidad: Periodicidad;
  /** Lo que se cobra cada vez: el mes, o el año. */
  monto: number;
  /** El día del primer cobro, si se corrió (lo pagado que sigue, o el mes gratis del anual). */
  inicio: Date | null;
  cancelaAlFinDelPeriodo: boolean;
  cobros: CobroExterno[];
  /** Los adicionales: se suman al cobro del período siguiente, como en Flow. */
  adicionales: LineaDeAdicional[];
}

/**
 * LA PASARELA DE MENTIRA, para desarrollo y pruebas (O3-RF12).
 *
 * Se comporta como Flow en lo que importa: inscribir la tarjeta devuelve una
 * dirección con un token, a la vuelta se pregunta por ese token, al suscribir
 * se cobra el primer mes, y cada cobro deja un aviso con su propio token que se
 * consulta aparte. Así el recorrido entero (pagar, volver, confirmar) pasa por
 * el mismo código que con Flow, sin salir a la red.
 *
 * La "página de la pasarela" es del front (`/pago-simulado?token=...`), con
 * dos botones que llaman a los endpoints simulados:
 *
 * - Aprobar: la tarjeta queda inscrita y los cobros salen.
 * - Rechazar: la tarjeta queda inscrita pero el cobro rebota, que es el caso
 *   que el comerciante tiene que ver (suscripción con problemas, O3-CA3).
 *
 * El estado vive en memoria: reiniciar el servidor lo borra. Es a propósito,
 * nada de esto es plata de nadie.
 */
export class PasarelaSimuladaAdapter extends PasarelaDeCobroPort {
  readonly nombre = 'simulada' as const;

  private secuencia = 0;
  private readonly clientes = new Map<string, ClienteSimulado>();
  private readonly inscripciones = new Map<string, InscripcionSimulada>();
  private readonly suscripciones = new Map<string, SuscripcionSimulada>();
  private readonly pagos = new Map<string, PagoNotificado>();
  private readonly avisosPendientes: string[] = [];
  private readonly cargos = new Map<string, CargoAlInstante & ResultadoDelCargo>();
  /** Lo eligió quien prueba: los cargos al instante rebotan. */
  private cargosRechazados = false;

  constructor(private readonly enlaces: EnlacesDeCobro) {
    super();
  }

  registrarCliente(cliente: ClienteParaCobrar): Promise<string> {
    const id = `cus_simulado_${this.idUnico()}`;
    this.clientes.set(id, { negocioId: cliente.negocioId, tarjeta: null, cobrosRechazados: false });
    return Promise.resolve(id);
  }

  prepararInscripcion(solicitud: SolicitudDeInscripcion): Promise<InscripcionPreparada> {
    const token = `inscripcion_simulada_${randomUUID()}`;
    this.inscripciones.set(token, {
      suscripcionId: solicitud.suscripcionId,
      clienteExternoId: solicitud.clienteExternoId,
      inscrita: false,
    });
    return Promise.resolve({
      url: this.enlaces.pagoSimulado(solicitud.subdominio, token, solicitud.origenDeVuelta),
      token,
    });
  }

  resultadoDeInscripcion(token: string): Promise<ResultadoDeInscripcion> {
    const inscripcion = this.inscripciones.get(token);
    if (inscripcion === undefined) {
      return Promise.resolve({ inscrita: false, clienteExternoId: null, tarjeta: null });
    }
    const cliente = this.clientes.get(inscripcion.clienteExternoId);
    return Promise.resolve({
      inscrita: inscripcion.inscrita,
      clienteExternoId: inscripcion.clienteExternoId,
      tarjeta: inscripcion.inscrita ? (cliente?.tarjeta ?? null) : null,
    });
  }

  crearSuscripcion(solicitud: SolicitudDeSuscripcion): Promise<SuscripcionExterna> {
    const id = `sus_simulada_${this.idUnico()}`;
    const suscripcion: SuscripcionSimulada = {
      clienteExternoId: solicitud.clienteExternoId,
      plan: solicitud.plan,
      periodicidad: solicitud.periodicidad,
      monto: solicitud.monto,
      inicio: solicitud.inicio,
      cancelaAlFinDelPeriodo: false,
      cobros: [],
      adicionales: [],
    };
    this.suscripciones.set(id, suscripcion);
    // Como Flow sin días de prueba: el primer mes se cobra al suscribir, salvo
    // que se haya corrido el inicio. Ese se cobra con `cobrarElMesSiguiente`.
    if (solicitud.inicio === null) {
      this.cobrar(suscripcion, new Date());
    }
    return Promise.resolve(this.foto(id, suscripcion));
  }

  suscripcionVivaDelCliente(solicitud: SolicitudDeSuscripcion): Promise<SuscripcionExterna | null> {
    for (const [id, suscripcion] of this.suscripciones) {
      if (
        suscripcion.clienteExternoId === solicitud.clienteExternoId &&
        suscripcion.plan === solicitud.plan &&
        suscripcion.periodicidad === solicitud.periodicidad &&
        suscripcion.monto === solicitud.monto &&
        !suscripcion.cancelaAlFinDelPeriodo
      ) {
        return Promise.resolve(this.foto(id, suscripcion));
      }
    }
    return Promise.resolve(null);
  }

  /** Cuántas suscripciones tiene el cliente, cobrando o no: para ver que no se dupliquen. */
  suscripcionesDe(clienteExternoId: string): number {
    return [...this.suscripciones.values()].filter((s) => s.clienteExternoId === clienteExternoId).length;
  }

  consultarSuscripcion(suscripcionExternaId: string): Promise<SuscripcionExterna> {
    const suscripcion = this.suscripciones.get(suscripcionExternaId);
    if (suscripcion === undefined) {
      return Promise.reject(
        new PasarelaNoRespondeException(`La pasarela simulada no conoce la suscripción ${suscripcionExternaId} (¿se reinició el servidor?).`),
      );
    }
    return Promise.resolve(this.foto(suscripcionExternaId, suscripcion));
  }

  consultarPago(token: string): Promise<PagoNotificado> {
    const pago = this.pagos.get(token);
    return pago === undefined ? Promise.reject(new PagoNoEncontradoException()) : Promise.resolve({ ...pago });
  }

  cancelarAlFinDelPeriodo(suscripcionExternaId: string): Promise<SuscripcionExterna> {
    const suscripcion = this.suscripciones.get(suscripcionExternaId);
    if (suscripcion === undefined) {
      return this.consultarSuscripcion(suscripcionExternaId);
    }
    suscripcion.cancelaAlFinDelPeriodo = true;
    return Promise.resolve(this.foto(suscripcionExternaId, suscripcion));
  }

  /** La misma referencia dos veces es el mismo cargo, como en la pasarela: no cobra otra vez. */
  cobrarAlInstante(cargo: CargoAlInstante): Promise<ResultadoDelCargo> {
    const yaHecho = this.cargos.get(cargo.referencia);
    if (yaHecho !== undefined) {
      return Promise.resolve({ pagado: yaHecho.pagado, ordenDePago: yaHecho.ordenDePago });
    }
    if (this.cargosRechazados) {
      return Promise.resolve({ pagado: false, ordenDePago: null });
    }
    const resultado = { pagado: true, ordenDePago: `orden_simulada_${this.siguiente()}` };
    this.cargos.set(cargo.referencia, { ...cargo, ...resultado });
    return Promise.resolve(resultado);
  }

  fijarAdicionales(suscripcionExternaId: string, lineas: LineaDeAdicional[]): Promise<void> {
    const suscripcion = this.suscripciones.get(suscripcionExternaId);
    if (suscripcion === undefined) {
      return this.consultarSuscripcion(suscripcionExternaId).then(() => undefined);
    }
    suscripcion.adicionales = lineas.filter((linea) => linea.cantidad > 0).map((linea) => ({ ...linea }));
    return Promise.resolve();
  }

  /** No hay llaves: la simulada no sale a la red. Lo que importa es que se diga. */
  comprobarLlaves(): Promise<ComprobacionDeLaPasarela> {
    return Promise.resolve({
      llavesFirman: null,
      ambiente: null,
      detalle: 'La pasarela es la simulada: los pagos se aprueban acá mismo y no se le cobra a nadie.',
    });
  }

  // ── Lo que hace quien prueba ─────────────────────────────────────────────

  /**
   * El botón de la página simulada. Devuelve a qué suscripción vuelve el
   * navegador, o `null` si el token no es de ninguna inscripción.
   */
  resolverInscripcion(token: string, decision: 'aprobar' | 'rechazar'): { suscripcionId: string } | null {
    const inscripcion = this.inscripciones.get(token);
    const cliente = inscripcion === undefined ? undefined : this.clientes.get(inscripcion.clienteExternoId);
    if (inscripcion === undefined || cliente === undefined) {
      return null;
    }
    inscripcion.inscrita = true;
    cliente.tarjeta = { ...TARJETA_SIMULADA };
    cliente.cobrosRechazados = decision === 'rechazar';
    return { suscripcionId: inscripcion.suscripcionId };
  }

  /**
   * Cobra el mes siguiente (o reintenta el que rebotó), como haría la pasarela
   * cada mes, y devuelve el token del aviso. Sirve para probar la renovación,
   * el cobro rechazado de un negocio que ya pagaba y el pago tardío.
   */
  cobrarElMesSiguiente(suscripcionExternaId: string, resultado: 'aprobado' | 'rechazado', ahora: Date): string {
    const suscripcion = this.suscripciones.get(suscripcionExternaId);
    if (suscripcion === undefined) {
      throw new PasarelaNoRespondeException(`La pasarela simulada no conoce la suscripción ${suscripcionExternaId}.`);
    }
    const cliente = this.clientes.get(suscripcion.clienteExternoId);
    if (cliente !== undefined) {
      cliente.cobrosRechazados = resultado === 'rechazado';
    }
    return this.cobrar(suscripcion, ahora);
  }

  /** Desde acá los cargos al instante salen rechazados, o de nuevo aprobados. */
  rechazarCargosAlInstante(rechazar: boolean): void {
    this.cargosRechazados = rechazar;
  }

  /** Los cargos al instante que quedaron cobrados. */
  cargosCobrados(): Array<CargoAlInstante & ResultadoDelCargo> {
    return [...this.cargos.values()];
  }

  /** Las cantidades de adicionales que tiene la suscripción. */
  adicionalesDe(suscripcionExternaId: string): LineaDeAdicional[] {
    return (this.suscripciones.get(suscripcionExternaId)?.adicionales ?? []).map((linea) => ({ ...linea }));
  }

  /** Los avisos de pago que la pasarela "mandaría" y todavía nadie leyó. */
  tomarAvisosPendientes(): string[] {
    return this.avisosPendientes.splice(0, this.avisosPendientes.length);
  }

  private cobrar(suscripcion: SuscripcionSimulada, ahora: Date): string {
    const rechazado = this.clientes.get(suscripcion.clienteExternoId)?.cobrosRechazados ?? false;
    const ordenDePago = `orden_simulada_${this.siguiente()}`;
    const ultimo = suscripcion.cobros[suscripcion.cobros.length - 1];

    if (ultimo !== undefined && ultimo.estado === 'impago') {
      // El que rebotó se reintenta: no se abre un período nuevo encima.
      ultimo.estado = rechazado ? 'impago' : 'pagado';
      ultimo.rechazado = rechazado;
      ultimo.ordenDePago = ordenDePago;
    } else {
      const desde = ultimo?.periodoHasta ?? suscripcion.inicio ?? ahora;
      suscripcion.cobros.push({
        referencia: `cobro_simulado_${this.siguiente()}`,
        estado: rechazado ? 'impago' : 'pagado',
        rechazado,
        // Como en Flow, los adicionales entran en el mismo cargo del período.
        monto: suscripcion.monto + suscripcion.adicionales.reduce((suma, l) => suma + l.precio * l.cantidad, 0),
        periodoDesde: desde,
        periodoHasta: mesesDespues(desde, suscripcion.periodicidad === 'anual' ? 12 : 1),
        ordenDePago,
      });
    }

    const token = `aviso_simulado_${randomUUID()}`;
    this.pagos.set(token, { ordenDePago, estado: rechazado ? 'rechazado' : 'pagado' });
    this.avisosPendientes.push(token);
    return token;
  }

  private foto(id: string, suscripcion: SuscripcionSimulada): SuscripcionExterna {
    const ultimo = suscripcion.cobros[suscripcion.cobros.length - 1];
    return {
      id,
      terminada: false,
      cancelaAlFinDelPeriodo: suscripcion.cancelaAlFinDelPeriodo,
      morosa: false,
      proximoCobro: suscripcion.cancelaAlFinDelPeriodo ? null : (ultimo?.periodoHasta ?? suscripcion.inicio),
      cobros: suscripcion.cobros.map((cobro) => ({ ...cobro })),
    };
  }

  private siguiente(): number {
    this.secuencia += 1;
    return this.secuencia;
  }

  /**
   * Los ids que quedan guardados en la base llevan una parte al azar: la
   * secuencia vuelve a 1 cada vez que se reinicia el servidor, y un
   * `sus_simulada_2` repetido chocaría con el índice único de la tabla.
   */
  private idUnico(): string {
    return `${this.siguiente()}_${randomUUID().slice(0, 8)}`;
  }
}

/** El mismo día, `meses` después; si no existe (31 de enero más un mes), el último del mes. */
function mesesDespues(fecha: Date, meses: number): Date {
  const resultado = new Date(fecha.getTime());
  const dia = resultado.getUTCDate();
  resultado.setUTCDate(1);
  resultado.setUTCMonth(resultado.getUTCMonth() + meses);
  const ultimoDelMes = new Date(Date.UTC(resultado.getUTCFullYear(), resultado.getUTCMonth() + 1, 0)).getUTCDate();
  resultado.setUTCDate(Math.min(dia, ultimoDelMes));
  return resultado;
}
