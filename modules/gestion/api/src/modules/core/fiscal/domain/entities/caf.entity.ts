import { AggregateRoot } from '@shared/domain/aggregate-root';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { diaChileno } from '@shared/domain/dia-chileno';
import {
  diaUtc,
  diasEntreDias,
  NivelAlerta,
  nivelAlertaPara,
  sumarMesesADia,
} from '../alertas-vencimiento';
import { CafPorVencer } from '../events/caf-por-vencer.event';
import { FolioAsignado } from '../events/folio-asignado.event';

import { Folio } from '../value-objects/folio.vo';
import { RangoFolios } from '../value-objects/rango-folios.vo';
import { TipoDte } from '../value-objects/tipo-dte.vo';
import { ArchivoCaf } from '../value-objects/archivo-caf.vo';
import { CafAgotadoException, CafVencidoException } from '../../fiscal.exceptions';
import { AmbienteSii } from '../value-objects/ambiente-sii.vo';

/** Meses de validez de un CAF desde su autorización por el SII (dato duro). */
export const MESES_VALIDEZ_CAF = 6;

export interface CafProps {
  tipoDte: TipoDte;
  /**
   * De qué SII vienen estos folios: de las pruebas o del de verdad. Los de uno
   * NO sirven en el otro. Ver `AmbienteSii`.
   */
  ambiente: AmbienteSii;
  rango: RangoFolios;
  archivo: ArchivoCaf;
  /** Fecha en que el SII autorizó el CAF; el vencimiento son 6 meses después. */
  fechaAutorizacion: Date;
  /** Último folio ENTREGADO del rango; null si todavía no se asignó ninguno (RN-06). */
  ultimoFolioAsignado: number | null;
  /** Peldaño de alerta ya notificado, para no repetir el aviso (RN-11). */
  ultimoNivelNotificado: NivelAlerta | null;
}

export interface CrearCaf {
  tipoDte: TipoDte;
  rango: RangoFolios;
  archivo: ArchivoCaf;
  fechaAutorizacion: Date;
  /**
   * OBLIGATORIO Y SIN VALOR POR DEFECTO. Un CAF sin saber de qué ambiente
   * viene no se puede usar para nada: no hay forma de decidir si sirve para
   * emitir de verdad. Que lo exija el compilador es la única garantía de que
   * ningún camino nuevo se olvide de decirlo.
   */
  ambiente: AmbienteSii;
}

/**
 * CAF (Código de Autorización de Folios): el lote de folios que el SII autoriza
 * para un tipo de DTE. Vence a los 6 MESES de autorizado (RN-08) y entrega sus
 * folios de forma SECUENCIAL y sin huecos (RN-06) hasta agotar el rango (RN-09).
 *
 * El reloj SIEMPRE llega por parámetro (`hoy: Date`): el vencimiento nunca se
 * calcula con la hora del sistema.
 */
export class Caf extends AggregateRoot<CafProps> {
  private constructor(props: CafProps, id?: UniqueEntityId) {
    super(props, id);
  }

  /** Nace sin folios entregados y sin alertas notificadas. Sin evento de creación. */
  static crear(datos: CrearCaf): Caf {
    return new Caf({
      tipoDte: datos.tipoDte,
      ambiente: datos.ambiente,
      rango: datos.rango,
      archivo: datos.archivo,
      fechaAutorizacion: datos.fechaAutorizacion,
      ultimoFolioAsignado: null,
      ultimoNivelNotificado: null,
    });
  }

  /** Rehidrata desde persistencia: sin eventos ni validaciones (el estado guardado ya fue válido). */
  static desdePersistencia(props: CafProps, id: UniqueEntityId): Caf {
    return new Caf(props, id);
  }

  /**
   * Día chileno (EXCLUSIVO) a partir del cual el CAF ya no sirve: el día que
   * autorizó el SII más 6 meses. RN-08.
   *
   * LAS DOS PUNTAS SE LEEN DISTINTO, Y ES A PROPÓSITO:
   *
   * - `fechaAutorizacion` se lee en UTC (`diaUtc`) porque no es un instante:
   *   es la fecha sin hora que trae el CAF del SII (`<FA>`), materializada como
   *   medianoche UTC por el parser. En UTC vuelve a salir el día que el SII
   *   escribió; en hora chilena saldría el anterior.
   * - `hoy` se lee en hora chilena (`estaVencido`), porque ahí sí hay un
   *   instante real y lo que importa es en qué día está el comerciante.
   *
   * Antes las dos puntas salían del calendario LOCAL del proceso, y por eso el
   * mismo CAF vencía distinto en el CI (UTC) que en una máquina en Chile.
   */
  diaVencimiento(): string {
    return sumarMesesADia(diaUtc(this.props.fechaAutorizacion), MESES_VALIDEZ_CAF);
  }

  /**
   * El mismo vencimiento como instante, a medianoche UTC, para mostrarlo y
   * ordenarlo (`consultar-folios`, el mensaje de `CafVencidoException`).
   *
   * NO se usa para decidir vigencia: eso lo hace `estaVencido` comparando días
   * chilenos. Un instante invita a comparar con `getTime()` y ahí es donde se
   * cuela otra vez el huso.
   */
  fechaVencimiento(): Date {
    return new Date(`${this.diaVencimiento()}T00:00:00.000Z`);
  }

  /** RN-08: vencido cuando el día chileno de `hoy` alcanzó el de vencimiento. */
  estaVencido(hoy: Date): boolean {
    return diaChileno(hoy) >= this.diaVencimiento();
  }

  /** Días completos que faltan para vencer (0 o negativo si ya venció). */
  diasParaVencer(hoy: Date): number {
    return diasEntreDias(diaChileno(hoy), this.diaVencimiento());
  }

  /** Folios que todavía no se entregaron del rango (RN-09). */
  foliosDisponibles(): number {
    if (this.props.ultimoFolioAsignado === null) {
      return this.props.rango.cantidad();
    }
    return this.props.rango.hasta - this.props.ultimoFolioAsignado;
  }

  /**
   * RN-06: entrega el SIGUIENTE folio del rango (secuencial, sin huecos).
   * RN-08: si el CAF está vencido lanza `CafVencidoException`.
   * RN-09: si ya no quedan folios lanza `CafAgotadoException`.
   * Registra `caf.folio_asignado`.
   */
  asignarSiguienteFolio(hoy: Date): Folio {
    if (this.estaVencido(hoy)) {
      throw new CafVencidoException(this.id.toString(), this.fechaVencimiento());
    }
    if (this.foliosDisponibles() === 0) {
      throw new CafAgotadoException(this.id.toString());
    }
    const siguiente =
      this.props.ultimoFolioAsignado === null
        ? this.props.rango.desde
        : this.props.ultimoFolioAsignado + 1;
    const folio = Folio.crear(siguiente);
    this.props.ultimoFolioAsignado = siguiente;
    this.record(
      new FolioAsignado(
        this.id.toString(),
        this.props.tipoDte.codigo,
        siguiente,
        this.foliosDisponibles(),
      ),
    );
    return folio;
  }

  /**
   * LOS FOLIOS QUE SE APARTA UNA CAJA INSTALADA (30-10-2026): un bloque de
   * folios SEGUIDOS, del siguiente sin entregar en adelante, para que la caja
   * imprima boletas con folio aunque no tenga internet.
   *
   * Avanza el mismo contador que `asignarSiguienteFolio`, así que lo apartado
   * deja de existir para el resto: ninguna venta en línea lo puede tomar. Si
   * quedan menos de los pedidos, entrega los que quedan de ESTE lote; el
   * bloque nunca se arma con dos lotes, porque cada folio se timbra con la
   * llave de su lote y la caja no tiene por qué saber dónde termina uno.
   *
   * No registra `caf.folio_asignado` por cada folio: apartar no es emitir, y
   * esos folios todavía no tienen documento.
   */
  apartarBloque(cantidad: number, hoy: Date): RangoFolios {
    if (this.estaVencido(hoy)) {
      throw new CafVencidoException(this.id.toString(), this.fechaVencimiento());
    }
    if (this.foliosDisponibles() === 0) {
      throw new CafAgotadoException(this.id.toString());
    }
    const desde =
      this.props.ultimoFolioAsignado === null
        ? this.props.rango.desde
        : this.props.ultimoFolioAsignado + 1;
    const hasta = Math.min(desde + Math.max(1, Math.floor(cantidad)) - 1, this.props.rango.hasta);
    this.props.ultimoFolioAsignado = hasta;
    return RangoFolios.crear(desde, hasta);
  }

  /**
   * RN-11: peldaño de la escalera de alertas (60/30/15/7) que corresponde a
   * `hoy`, o null si falta más de 60 días o si ya venció.
   */
  nivelAlerta(hoy: Date): NivelAlerta | null {
    return nivelAlertaPara(this.diasParaVencer(hoy));
  }

  /**
   * RN-11: evalúa la escalera y, si se alcanzó un peldaño MÁS URGENTE que el
   * último notificado, registra `caf.por_vencer` UNA vez por nivel. Idempotente
   * dentro del mismo peldaño: llamarla de nuevo sin cambiar de nivel no reemite.
   * El `hoy` llega por parámetro (lo dispara application, ej. un cron diario).
   */
  evaluarAlertaVencimiento(hoy: Date): void {
    const nivel = this.nivelAlerta(hoy);
    if (nivel === null) {
      return;
    }
    if (this.props.ultimoNivelNotificado !== null && nivel >= this.props.ultimoNivelNotificado) {
      return;
    }
    this.props.ultimoNivelNotificado = nivel;
    this.record(
      new CafPorVencer(
        this.id.toString(),
        this.props.tipoDte.codigo,
        nivel,
        this.diasParaVencer(hoy),
        this.foliosDisponibles(),
      ),
    );
  }

  get tipoDte(): TipoDte {
    return this.props.tipoDte;
  }

  get ambiente(): AmbienteSii {
    return this.props.ambiente;
  }

  get rango(): RangoFolios {
    return this.props.rango;
  }

  get archivo(): ArchivoCaf {
    return this.props.archivo;
  }

  get fechaAutorizacion(): Date {
    return this.props.fechaAutorizacion;
  }

  get ultimoFolioAsignado(): number | null {
    return this.props.ultimoFolioAsignado;
  }

  /** Peldaño de alerta ya notificado (RN-11); expuesto para que la persistencia real lo conserve. */
  get ultimoNivelNotificado(): NivelAlerta | null {
    return this.props.ultimoNivelNotificado;
  }
}
