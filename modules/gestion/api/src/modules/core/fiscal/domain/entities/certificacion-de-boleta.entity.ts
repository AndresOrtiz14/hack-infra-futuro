import { AggregateRoot } from '@shared/domain/aggregate-root';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import {
  FoliosDePruebaInsuficientesException,
  PasoDeCertificacionFueraDeOrdenException,
} from '../../fiscal.exceptions';

/** Cuántas boletas tiene el set de pruebas de boleta del SII. */
export const CASOS_DEL_SET = 5;

/**
 * LOS PASOS DE LA CERTIFICACIÓN, en el orden en que se hacen (PRD de la
 * certificación guiada, §3).
 *
 * `folios_de_prueba` y `set_emitido` no se marcan: se cumplen subiendo el
 * archivo y emitiendo el set. Los demás los hace el dueño en el sitio del SII
 * (o llegan por correo, como la aprobación) y se marcan a mano.
 */
export type PasoDeCertificacion =
  | 'postulado'
  | 'set_pedido'
  | 'folios_de_prueba'
  | 'set_emitido'
  | 'revision_pedida'
  | 'set_aprobado'
  | 'declaracion'
  | 'desafiliado';

export const PASOS_DE_CERTIFICACION: readonly PasoDeCertificacion[] = [
  'postulado',
  'set_pedido',
  'folios_de_prueba',
  'set_emitido',
  'revision_pedida',
  'set_aprobado',
  'declaracion',
  'desafiliado',
];

/** Los que se marcan a mano. */
export type PasoMarcable = Exclude<PasoDeCertificacion, 'folios_de_prueba' | 'set_emitido'>;

export const PASOS_MARCABLES: readonly PasoMarcable[] = [
  'postulado',
  'set_pedido',
  'revision_pedida',
  'set_aprobado',
  'declaracion',
  'desafiliado',
];

/** Un intento de mandar el set. Cada uno quema sus folios, salga como salga. */
export interface EnvioDelSet {
  trackId: string;
  /** Primer y último folio que usó este intento. */
  desde: number;
  hasta: number;
  enviadoEl: Date;
  /** Lo que contestó el SII la última vez que se le preguntó. `null` antes de preguntar. */
  estado: string | null;
  glosa: string | null;
  aceptados: number | null;
  rechazados: number | null;
  reparos: number | null;
  consultadoEl: Date | null;
}

/** El reporte de consumo de folios del día del set. */
export interface ReporteDelSet {
  trackId: string;
  /** El día que declara, `AAAA-MM-DD`. */
  dia: string;
  /** El SII numera los reportes del mismo día: el segundo va con 2. */
  secuencia: number;
  enviadoEl: Date;
}

/** El archivo de folios de prueba cargado. El archivo mismo va cifrado aparte. */
export interface FoliosDePrueba {
  desde: number;
  hasta: number;
  cargadosEl: Date;
}

export interface CertificacionDeBoletaProps {
  /**
   * El día en que el negocio entró al ambiente de pruebas, `AAAA-MM-DD`. No es
   * un dato de adorno: en certificación no hay resolución, y el set va con
   * número 0 y ESTA fecha. Una fecha distinta a la que tiene el SII hace
   * rechazar el set.
   */
  postuladoEl: string | null;
  setPedidoEl: Date | null;
  /**
   * Si hoy emite boletas en el sistema gratuito del SII (código 890). `null`
   * mientras no conteste: de eso depende si al final tiene que desafiliarse.
   */
  usaSistemaGratuito: boolean | null;
  foliosDePrueba: FoliosDePrueba | null;
  /** El próximo folio de prueba libre. Avanza con cada intento, nunca retrocede. */
  siguienteFolio: number | null;
  envios: EnvioDelSet[];
  reporte: ReporteDelSet | null;
  revisionPedidaEl: Date | null;
  aprobadoEl: Date | null;
  declaracionEl: Date | null;
  desafiliadoEl: Date | null;
}

const DIA = /^\d{4}-\d{2}-\d{2}$/;

/**
 * LA CERTIFICACIÓN DE BOLETA DE UN NEGOCIO ANTE EL SII.
 *
 * El SII no autoriza software: autoriza a cada negocio, con su RUT. Mientras
 * HiGestio no sea Proveedor Autorizado de Boleta, cada cliente nuevo pasa por
 * un set de pruebas, y esto guarda en qué va.
 *
 * LAS REGLAS DE ORDEN NO SON BUROCRACIA. Cada una evita un error que ya costó
 * caro o que deja al cliente sin poder emitir:
 * - No se emite el set sin postulación ni set pedido: el SII no lo revisa.
 * - No se pide la revisión sin un envío aceptado y su reporte de folios: se
 *   gasta la única revisión en algo que va a rechazar.
 * - No se marca la desafiliación antes de la declaración: desafiliarse antes
 *   deja al negocio sin poder emitir en el hueco entre una cosa y la otra.
 *
 * Una vez emitido el set, un envío nuevo invalida el reporte y la revisión
 * pedida (van atados al envío anterior), pero NO la aprobación: después de
 * aprobado no hay nada que volver a mandar.
 */
export class CertificacionDeBoleta extends AggregateRoot<CertificacionDeBoletaProps> {
  private constructor(props: CertificacionDeBoletaProps, id?: UniqueEntityId) {
    super(props, id);
  }

  static nueva(): CertificacionDeBoleta {
    return new CertificacionDeBoleta({
      postuladoEl: null,
      setPedidoEl: null,
      usaSistemaGratuito: null,
      foliosDePrueba: null,
      siguienteFolio: null,
      envios: [],
      reporte: null,
      revisionPedidaEl: null,
      aprobadoEl: null,
      declaracionEl: null,
      desafiliadoEl: null,
    });
  }

  static desdePersistencia(props: CertificacionDeBoletaProps, id: UniqueEntityId): CertificacionDeBoleta {
    return new CertificacionDeBoleta(props, id);
  }

  get postuladoEl(): string | null {
    return this.props.postuladoEl;
  }
  get setPedidoEl(): Date | null {
    return this.props.setPedidoEl;
  }
  get usaSistemaGratuito(): boolean | null {
    return this.props.usaSistemaGratuito;
  }
  get foliosDePrueba(): FoliosDePrueba | null {
    return this.props.foliosDePrueba;
  }
  get siguienteFolio(): number | null {
    return this.props.siguienteFolio;
  }
  get envios(): ReadonlyArray<EnvioDelSet> {
    return this.props.envios;
  }
  get reporte(): ReporteDelSet | null {
    return this.props.reporte;
  }
  get revisionPedidaEl(): Date | null {
    return this.props.revisionPedidaEl;
  }
  get aprobadoEl(): Date | null {
    return this.props.aprobadoEl;
  }
  get declaracionEl(): Date | null {
    return this.props.declaracionEl;
  }
  get desafiliadoEl(): Date | null {
    return this.props.desafiliadoEl;
  }

  /** Cuántos folios de prueba quedan sin usar. */
  get foliosLibres(): number {
    const folios = this.props.foliosDePrueba;
    if (folios === null || this.props.siguienteFolio === null) return 0;
    return Math.max(folios.hasta - this.props.siguienteFolio + 1, 0);
  }

  /** El último intento, salga como haya salido. */
  ultimoEnvio(): EnvioDelSet | null {
    return this.props.envios.at(-1) ?? null;
  }

  /**
   * EL ENVÍO QUE SIRVE: el último, si el SII lo recibió entero (EPR) con las
   * cinco boletas aceptadas y ninguna rechazada. Los reparos no lo invalidan:
   * son avisos, y el revisor del set los mira aparte.
   *
   * Es el ÚLTIMO y no cualquiera: si después de uno bueno se mandó otro, el que
   * se va a informar es el nuevo, y ese todavía no se sabe cómo salió.
   */
  envioAceptado(): EnvioDelSet | null {
    const ultimo = this.ultimoEnvio();
    if (ultimo === null) return null;
    const aceptado =
      ultimo.estado === 'EPR' && (ultimo.rechazados ?? 0) === 0 && (ultimo.aceptados ?? 0) >= CASOS_DEL_SET;
    return aceptado ? ultimo : null;
  }

  /**
   * Los folios que se quemaron en intentos que no sirvieron. El reporte de
   * folios los declara como ANULADOS: sin eso, la numeración queda con hoyos y
   * el SII lo nota. Solo los del archivo de folios cargado ahora.
   */
  foliosQuemados(): number[] {
    const aceptado = this.envioAceptado();
    const folios = this.props.foliosDePrueba;
    return this.props.envios
      .filter((envio) => envio !== aceptado)
      .flatMap((envio) => Array.from({ length: envio.hasta - envio.desde + 1 }, (_, i) => envio.desde + i))
      .filter((folio) => folios === null || (folio >= folios.desde && folio <= folios.hasta));
  }

  /** El primer paso que falta, o `completa`. Es lo que la pantalla muestra como "ahora". */
  pasoActual(): PasoDeCertificacion | 'completa' {
    if (this.props.postuladoEl === null) return 'postulado';
    if (this.props.setPedidoEl === null) return 'set_pedido';
    if (this.props.aprobadoEl === null) {
      const aceptado = this.envioAceptado();
      if (aceptado === null || this.props.reporte === null) {
        // Sin folios que usar, lo que toca es cargar folios, no emitir.
        return this.foliosLibres < CASOS_DEL_SET && aceptado === null ? 'folios_de_prueba' : 'set_emitido';
      }
      if (this.props.revisionPedidaEl === null) return 'revision_pedida';
      return 'set_aprobado';
    }
    if (this.props.declaracionEl === null) return 'declaracion';
    if (this.props.usaSistemaGratuito !== false && this.props.desafiliadoEl === null) return 'desafiliado';
    return 'completa';
  }

  estaCompleta(): boolean {
    return this.pasoActual() === 'completa';
  }

  // ── Lo que hace el dueño ────────────────────────────────────────────────

  /**
   * "YA POSTULÉ", con el día. Se puede corregir mientras no se haya mandado
   * ningún set: después, esa fecha ya viaja adentro de las boletas enviadas.
   */
  marcarPostulacion(dia: string): void {
    if (!DIA.test(dia) || Number.isNaN(new Date(`${dia}T12:00:00`).getTime())) {
      throw new PasoDeCertificacionFueraDeOrdenException('postulado', 'una fecha válida, como 2026-09-18');
    }
    if (this.props.envios.length > 0 && this.props.postuladoEl !== dia) {
      throw new PasoDeCertificacionFueraDeOrdenException(
        'postulado',
        'que no se haya mandado el set: la fecha ya viaja adentro de las boletas enviadas',
      );
    }
    this.props.postuladoEl = dia;
  }

  marcarSetPedido(ahora: Date): void {
    this.exigir('set_pedido', this.props.postuladoEl !== null, 'postular al ambiente de pruebas');
    this.props.setPedidoEl ??= ahora;
  }

  responderSistemaGratuito(usa: boolean): void {
    if (this.props.desafiliadoEl !== null && !usa) {
      throw new PasoDeCertificacionFueraDeOrdenException('desafiliado', 'desmarcar primero la desafiliación');
    }
    this.props.usaSistemaGratuito = usa;
  }

  marcarRevisionPedida(ahora: Date): void {
    this.exigir('revision_pedida', this.envioAceptado() !== null, 'que el SII acepte las cinco boletas del set');
    this.exigir('revision_pedida', this.props.reporte !== null, 'mandar el reporte de folios del set');
    this.props.revisionPedidaEl ??= ahora;
  }

  marcarAprobado(ahora: Date): void {
    this.exigir('set_aprobado', this.props.revisionPedidaEl !== null, 'pedirle la revisión al SII');
    this.props.aprobadoEl ??= ahora;
  }

  marcarDeclaracion(ahora: Date): void {
    this.exigir('declaracion', this.props.aprobadoEl !== null, 'que el SII apruebe el set');
    this.props.declaracionEl ??= ahora;
  }

  marcarDesafiliacion(ahora: Date): void {
    this.exigir(
      'desafiliado',
      this.props.declaracionEl !== null,
      'firmar la declaración de cumplimiento (desafiliarse antes te deja sin poder emitir)',
    );
    this.exigir('desafiliado', this.props.usaSistemaGratuito === true, 'contar que emites en el sistema gratuito del SII');
    this.props.desafiliadoEl ??= ahora;
  }

  /**
   * DESHACER UN PASO MARCADO POR ERROR. Solo si lo que viene después todavía no
   * pasó: desmarcar la postulación con el set ya enviado, por ejemplo, dejaría
   * la historia sin sentido.
   */
  desmarcar(paso: PasoMarcable): void {
    const p = this.props;
    const bloqueado: Record<PasoMarcable, boolean> = {
      postulado: p.setPedidoEl !== null || p.foliosDePrueba !== null || p.envios.length > 0,
      set_pedido: p.envios.length > 0,
      revision_pedida: p.aprobadoEl !== null,
      set_aprobado: p.declaracionEl !== null,
      declaracion: p.desafiliadoEl !== null,
      desafiliado: false,
    };
    if (bloqueado[paso]) {
      throw new PasoDeCertificacionFueraDeOrdenException(paso, 'desmarcar antes los pasos que vienen después');
    }
    switch (paso) {
      case 'postulado':
        p.postuladoEl = null;
        return;
      case 'set_pedido':
        p.setPedidoEl = null;
        return;
      case 'revision_pedida':
        p.revisionPedidaEl = null;
        return;
      case 'set_aprobado':
        p.aprobadoEl = null;
        return;
      case 'declaracion':
        p.declaracionEl = null;
        return;
      case 'desafiliado':
        p.desafiliadoEl = null;
        return;
    }
  }

  // ── Lo que hace HiGestio ────────────────────────────────────────────────

  /**
   * UN ARCHIVO DE FOLIOS DE PRUEBA NUEVO. Reemplaza al anterior: se carga otro
   * cuando se acabaron o cuando el primero salió malo. Los envíos anteriores
   * quedan en la historia.
   */
  cargarFoliosDePrueba(desde: number, hasta: number, ahora: Date): void {
    this.exigir('folios_de_prueba', this.props.postuladoEl !== null, 'postular al ambiente de pruebas');
    this.props.foliosDePrueba = { desde, hasta, cargadosEl: ahora };
    this.props.siguienteFolio = desde;
  }

  /** Los folios que usaría el próximo intento. */
  foliosParaElSet(): { desde: number; hasta: number } {
    this.exigir('set_emitido', this.props.postuladoEl !== null, 'postular al ambiente de pruebas');
    this.exigir('set_emitido', this.props.setPedidoEl !== null, 'pedir el set de pruebas en el SII');
    this.exigir('set_emitido', this.props.aprobadoEl === null, 'nada: el SII ya aprobó el set');
    if (this.props.foliosDePrueba === null || this.props.siguienteFolio === null) {
      throw new FoliosDePruebaInsuficientesException(0);
    }
    if (this.foliosLibres < CASOS_DEL_SET) {
      throw new FoliosDePruebaInsuficientesException(this.foliosLibres);
    }
    const desde = this.props.siguienteFolio;
    return { desde, hasta: desde + CASOS_DEL_SET - 1 };
  }

  /**
   * EL SII RECIBIÓ UN ENVÍO. Los folios quedan quemados pase lo que pase, y lo
   * que colgaba del envío anterior (el reporte y la revisión pedida) deja de
   * valer: se informa este, no el otro.
   */
  registrarEnvio(trackId: string, desde: number, hasta: number, ahora: Date): void {
    this.props.envios = [
      ...this.props.envios,
      {
        trackId,
        desde,
        hasta,
        enviadoEl: ahora,
        estado: null,
        glosa: null,
        aceptados: null,
        rechazados: null,
        reparos: null,
        consultadoEl: null,
      },
    ];
    this.props.siguienteFolio = Math.max(this.props.siguienteFolio ?? hasta + 1, hasta + 1);
    this.props.reporte = null;
    this.props.revisionPedidaEl = null;
  }

  /** Lo que contestó el SII al preguntarle por un envío. */
  registrarEstado(
    trackId: string,
    estado: {
      estado: string;
      glosa: string | null;
      aceptados: number | null;
      rechazados: number | null;
      reparos: number | null;
    },
    ahora: Date,
  ): void {
    this.props.envios = this.props.envios.map((envio) =>
      envio.trackId === trackId ? { ...envio, ...estado, consultadoEl: ahora } : envio,
    );
  }

  /** La secuencia del próximo reporte: el SII numera los del mismo día. */
  secuenciaDelReporte(dia: string): number {
    const anterior = this.props.reporte;
    return anterior !== null && anterior.dia === dia ? anterior.secuencia + 1 : 1;
  }

  registrarReporte(trackId: string, dia: string, secuencia: number, ahora: Date): void {
    this.exigir('set_emitido', this.envioAceptado() !== null, 'que el SII acepte las cinco boletas del set');
    this.props.reporte = { trackId, dia, secuencia, enviadoEl: ahora };
  }

  private exigir(paso: PasoDeCertificacion, cumple: boolean, falta: string): void {
    if (!cumple) {
      throw new PasoDeCertificacionFueraDeOrdenException(paso, falta);
    }
  }
}
