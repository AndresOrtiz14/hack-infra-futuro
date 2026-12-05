import { AggregateRoot } from '@shared/domain/aggregate-root';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { Money } from '@shared/domain/value-objects/money.vo';
import { diaChileno } from '@shared/domain/dia-chileno';
import { EstadoCierreCaja } from '../value-objects/estado-cierre-caja.vo';
import { ResumenCierre } from '../value-objects/resumen-cierre.vo';
import { Billetaje } from '../value-objects/billetaje.vo';
import { LineaDeCierre } from '../value-objects/linea-de-cierre.vo';
import { CajaCerradaEvent } from '../events/caja-cerrada.event';
import {
  CierreYaCerradoException,
  CierreNoReabribleException,
  MotivoObligatorioException,
} from '../../tesoreria.exceptions';

export interface CierreCajaProps {
  /** Cuenta cuyo día se cierra — solo por id. */
  cuentaId: UniqueEntityId;
  /** Día que abarca el cierre. A lo más un cierre por (cuenta, fecha): RN-15. */
  fecha: Date;
  estado: EstadoCierreCaja;
  /**
   * El saldo de la cuenta EN EL MOMENTO de abrir, congelado acá. Es la base
   * del cuadre del servidor: sin esta foto, el saldo inicial se reconstruía
   * restando movimientos hacia atrás — un cálculo que cada consumidor hacía
   * por su cuenta y ninguno igual. `null` solo en cierres anteriores a que
   * existiera el dato.
   */
  saldoAlAbrir: Money | null;
  /** Foto congelada del día; null mientras el cierre sigue abierto. */
  resumen: ResumenCierre | null;
  /** El conteo corte por corte, si el cajero lo hizo. Solo tras cerrar. */
  billetaje: Billetaje | null;
  /** Cuándo se cerró; null mientras siga abierto. */
  cerradoEn: Date | null;
  /**
   * EL CUADRE POR MEDIO (C2): una línea por medio con movimiento en el turno,
   * con lo esperado, lo declarado y el descuadre. Vacío en los cierres
   * anteriores a que existiera: esos siguen leyéndose por el resumen plano,
   * que no cambia de significado.
   */
  lineas: LineaDeCierre[];
  /**
   * Hubo cobros con tarjeta y el cajero cerró sin voucher (o con $0). No se
   * bloquea —la máquina se queda sin papel— pero no se disimula.
   */
  sinVoucher: boolean;
  /**
   * C5: si este cierre fue reabierto, el id del cierre nuevo que lo reemplaza
   * y el motivo. El original no se edita ni se borra: queda como estaba, con
   * la marca. `null` en los cierres vigentes.
   */
  reemplazadoPor: UniqueEntityId | null;
  motivoReapertura: string | null;
  /**
   * EL CORTE DEL TURNO REABIERTO (24-10-2026): la hora en que se cerró el
   * turno original. El arqueo cuenta las ventas y los cobros del LOCAL por
   * hora, y sin corte el turno reabierto del lunes esperaba también la tarjeta
   * del martes, que es de la caja que abrió después. El kardex de la caja no
   * se corta: es solo de esta caja, y lo que se anota al reabrir es del turno.
   * `null` en los turnos que nunca se reabrieron (y en los de antes).
   */
  corteDelLocal?: Date | null;
  /**
   * LO QUE SE LLEVÓ AL CERRAR (revisión del 28-11): lo contado menos lo que se
   * dejó en el cajón. Queda en el cierre porque su movimiento de caja se anota
   * después y puede fallar: con el monto acá, la apertura siguiente lo asienta
   * si falta, igual que el descuadre. `null` sin retiro (y en los de antes).
   */
  retiroAlCerrar?: Money | null;
  /**
   * P4: la versión optimista con que se LEYÓ este cierre. Toda escritura del
   * turno es un UPDATE condicional `WHERE version = :v` (mismo patrón que la
   * comanda del salón): si otra pantalla escribió en el medio, el segundo
   * afecta cero filas y recibe `CierreModificadoException` en vez de pisar el
   * arqueo que el otro acaba de grabar. Nace en 0 y la incrementa el
   * repositorio en cada guardado.
   */
  version: number;
}

export interface CrearCierreCajaParams {
  cuentaId: UniqueEntityId;
  fecha: Date;
  saldoAlAbrir: Money;
}

/**
 * Agregado CierreCaja: el arqueo diario de una cuenta. En el Django de
 * referencia el cierre era solo una vista informativa (`cierre_caja`,
 * `core/views.py` l.6402) que recalculaba todo al vuelo; acá nace como
 * agregado persistente: se abre, application/reporting calcula el resumen
 * (cobros, egresos, ventas del día, saldos) y `cerrar(resumen)` lo congela
 * para siempre (RN-16).
 */
export class CierreCaja extends AggregateRoot<CierreCajaProps> {
  private constructor(props: CierreCajaProps, id?: UniqueEntityId) {
    super(props, id);
  }

  /**
   * Abre el cierre del día. `fecha` la trae el llamador (reloj explícito).
   * RN-15 (unicidad por cuenta y fecha) se valida en el caso de uso con
   * `CierreCajaRepository.buscarPorCuentaYFecha` — es una regla entre agregados.
   */
  static crear(params: CrearCierreCajaParams): CierreCaja {
    return CierreCaja.crearConId(params);
  }

  /** Igual que `crear`, con el id decidido antes (la apertura lo usa en la referencia del ajuste). */
  static crearConId(params: CrearCierreCajaParams, id?: UniqueEntityId): CierreCaja {
    return new CierreCaja({
      cuentaId: params.cuentaId,
      fecha: params.fecha,
      estado: EstadoCierreCaja.ABIERTO,
      saldoAlAbrir: params.saldoAlAbrir,
      resumen: null,
      billetaje: null,
      cerradoEn: null,
      lineas: [],
      sinVoucher: false,
      reemplazadoPor: null,
      motivoReapertura: null,
      version: 0,
    }, id);
  }

  /**
   * REABRIR (C5-RF5): el turno se vuelve a cerrar. NO se reabre este mismo
   * agregado (RN-16: lo cerrado no muta): este queda marcado `reemplazado`,
   * con quién lo reemplaza y por qué, y se devuelve un cierre NUEVO abierto
   * para la misma cuenta, con el MISMO `saldoAlAbrir` y la MISMA fecha de
   * apertura: es el mismo turno, el cajero pasa de nuevo por el paso a paso.
   * Un reemplazado no se vuelve a reabrir (C5-RN2): se reabre el vigente.
   */
  reabrir(motivo: string): CierreCaja {
    if (!this.props.estado.esCerrado()) {
      throw new CierreNoReabribleException(this.id.toString(), this.props.estado.codigo);
    }
    const limpio = motivo.trim();
    if (limpio.length === 0) {
      throw new MotivoObligatorioException('reabrir un cierre');
    }
    const nuevo = new CierreCaja({
      cuentaId: this.props.cuentaId,
      fecha: this.props.fecha,
      estado: EstadoCierreCaja.ABIERTO,
      saldoAlAbrir: this.props.saldoAlAbrir,
      resumen: null,
      billetaje: null,
      cerradoEn: null,
      lineas: [],
      sinVoucher: false,
      reemplazadoPor: null,
      motivoReapertura: null,
      // Reabierto dos veces, el corte sigue siendo el del primer cierre.
      corteDelLocal: this.props.corteDelLocal ?? this.props.cerradoEn,
      version: 0,
    });
    this.props.estado = EstadoCierreCaja.REEMPLAZADO;
    this.props.reemplazadoPor = nuevo.id;
    this.props.motivoReapertura = limpio;
    return nuevo;
  }

  /** Rehidrata desde persistencia: sin eventos ni validaciones (el estado guardado ya fue válido). */
  static desdePersistencia(props: CierreCajaProps, id: UniqueEntityId): CierreCaja {
    return new CierreCaja(props, id);
  }

  /**
   * Congela el resumen del día y deja el cierre inmutable (RN-16: repetir
   * lanza `CierreYaCerradoException`). El resumen llega CALCULADO desde
   * application/reporting (RN-17); el agregado no re-agrega nada, solo lo
   * congela y publica `caja.cerrada`.
   */
  cerrar(
    resumen: ResumenCierre,
    opciones?: {
      billetaje?: Billetaje | null;
      cerradoEn?: Date;
      lineas?: LineaDeCierre[];
      sinVoucher?: boolean;
      retiroAlCerrar?: Money | null;
    },
  ): void {
    if (!this.props.estado.esAbierto()) {
      throw new CierreYaCerradoException(this.fechaIso);
    }
    this.props.resumen = resumen;
    this.props.billetaje = opciones?.billetaje ?? null;
    this.props.cerradoEn = opciones?.cerradoEn ?? null;
    this.props.lineas = opciones?.lineas ?? [];
    this.props.sinVoucher = opciones?.sinVoucher ?? false;
    this.props.retiroAlCerrar = opciones?.retiroAlCerrar ?? null;
    this.props.estado = EstadoCierreCaja.CERRADO;
    this.record(
      new CajaCerradaEvent(
        this.id.toString(),
        this.props.cuentaId.toString(),
        this.fechaIso,
        resumen.cobros.pesos,
        resumen.egresos.pesos,
        resumen.ventasDelDia.pesos,
        resumen.saldoInicial.pesos,
        resumen.saldoFinal.pesos,
        resumen.descuadre().pesos,
        this.props.lineas.map((l) => ({ ...l.aRegistro(), descuadre: l.descuadre()?.pesos ?? null })),
        this.props.sinVoucher,
      ),
    );
  }

  /**
   * El día que abarca el cierre, 'AAAA-MM-DD', en el calendario de CHILE.
   *
   * `props.fecha` es el INSTANTE en que se abrió la caja (el front manda
   * `new Date()`, la columna es `timestamptz`), así que sacarle el día con
   * `toISOString()` daba el día en UTC: el que cierra a las 21:00 veía su
   * cierre de hoy fechado mañana, todas las noches. Ver `diaChileno`.
   */
  private get fechaIso(): string {
    return diaChileno(this.props.fecha);
  }

  get cuentaId(): UniqueEntityId {
    return this.props.cuentaId;
  }

  get fecha(): Date {
    return this.props.fecha;
  }

  get estado(): EstadoCierreCaja {
    return this.props.estado;
  }

  get resumen(): ResumenCierre | null {
    return this.props.resumen;
  }

  get saldoAlAbrir(): Money | null {
    return this.props.saldoAlAbrir;
  }

  get billetaje(): Billetaje | null {
    return this.props.billetaje;
  }

  get cerradoEn(): Date | null {
    return this.props.cerradoEn;
  }

  get lineas(): LineaDeCierre[] {
    return this.props.lineas;
  }

  get sinVoucher(): boolean {
    return this.props.sinVoucher;
  }

  get reemplazadoPor(): UniqueEntityId | null {
    return this.props.reemplazadoPor;
  }

  get motivoReapertura(): string | null {
    return this.props.motivoReapertura;
  }

  /** Hasta dónde cuentan las ventas y la tarjeta del local (ver `CierreCajaProps.corteDelLocal`). */
  get corteDelLocal(): Date | null {
    return this.props.corteDelLocal ?? null;
  }

  /** Lo que se llevó al cerrar (ver `CierreCajaProps.retiroAlCerrar`). */
  get retiroAlCerrar(): Money | null {
    return this.props.retiroAlCerrar ?? null;
  }

  get version(): number {
    return this.props.version;
  }
}
