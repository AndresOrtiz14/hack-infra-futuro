import { ValueObject } from '@shared/domain/value-object';
import { Money } from '@shared/domain/value-objects/money.vo';

/**
 * Los medios que se cuadran en un cierre. `tarjeta` junta débito y crédito:
 * el voucher de la máquina Transbank trae UN total, así que el cajero declara
 * uno solo. En el cálculo se distinguen (el reporte de abonos los necesita
 * separados); en el cuadre se muestran juntos.
 */
export type MedioDeCierre = 'efectivo' | 'tarjeta' | 'transferencia' | 'cheque';

interface LineaDeCierreProps {
  medio: MedioDeCierre;
  /** Lo que el sistema dice que entró por ese medio en el turno. Lo calcula el servidor. */
  esperado: Money;
  /**
   * Lo que el cajero declaró: contó (efectivo), digitó del voucher (tarjeta),
   * verificó (transferencia). `null` = no se declaró, que NO es lo mismo que
   * declarar cero: sin declaración no hay veredicto.
   */
  declarado: Money | null;
  /**
   * C3: el "NUMERO DE VENTAS" del voucher de la máquina, para tarjeta. Es la
   * segunda cifra del voucher y la que permite distinguir "una venta cobrada
   * dos veces" de "un monto mal digitado". Opcional: no todos lo anotan.
   */
  operaciones: number | null;
}

/**
 * EL CUADRE DE UN MEDIO DENTRO DEL CIERRE.
 *
 * Arqueo y cierre son dos cosas distintas: el arqueo cuenta el papel del cajón;
 * el cierre concilia cada medio contra su fuente de verdad externa (el cajón,
 * el voucher de la máquina, los comprobantes de transferencia). Esta línea es
 * esa conciliación para un medio: esperado, declarado, y la diferencia.
 *
 * El descuadre de tarjeta o transferencia NO mueve plata: es un registro para
 * investigar. Solo el efectivo se cuadra contra un saldo real.
 */
export class LineaDeCierre extends ValueObject<LineaDeCierreProps> {
  private constructor(props: LineaDeCierreProps) {
    super(props);
  }

  static crear(params: {
    medio: MedioDeCierre;
    esperado: Money;
    declarado: Money | null;
    operaciones?: number | null;
  }): LineaDeCierre {
    // EL CAJÓN SÍ PUEDE ESPERAR MENOS DE CERO: si se sacó más plata de la que
    // el sistema vio entrar (una venta que no se anotó, un vuelto de más), el
    // efectivo esperado queda en rojo. Es justo el turno que más importa
    // cerrar, y antes reventaba con un error interno y la caja quedaba abierta
    // para siempre. Los otros medios salen de cobros pagados: ahí un negativo
    // sí es un dato roto.
    if (params.esperado.esNegativo() && params.medio !== 'efectivo') {
      throw new Error(`El esperado de ${params.medio} no puede ser negativo`);
    }
    if (params.declarado !== null && params.declarado.esNegativo()) {
      throw new Error(`Lo declarado en ${params.medio} no puede ser negativo`);
    }
    const operaciones = params.operaciones ?? null;
    if (operaciones !== null && (!Number.isInteger(operaciones) || operaciones < 0)) {
      throw new Error(`Las operaciones del voucher de ${params.medio} tienen que ser un entero no negativo`);
    }
    return new LineaDeCierre({ medio: params.medio, esperado: params.esperado, declarado: params.declarado, operaciones });
  }

  get medio(): MedioDeCierre {
    return this.props.medio;
  }

  get esperado(): Money {
    return this.props.esperado;
  }

  get declarado(): Money | null {
    return this.props.declarado;
  }

  /** C3: cuántas operaciones dice el voucher. `null` si no se anotó. */
  get operaciones(): number | null {
    return this.props.operaciones;
  }

  /** `null` mientras no se declaró: no hay veredicto sin declaración. */
  descuadre(): Money | null {
    if (this.props.declarado === null) {
      return null;
    }
    return this.props.declarado.restar(this.props.esperado);
  }

  aRegistro(): { medio: MedioDeCierre; esperado: number; declarado: number | null; operaciones: number | null } {
    return {
      medio: this.props.medio,
      esperado: this.props.esperado.pesos,
      declarado: this.props.declarado?.pesos ?? null,
      operaciones: this.props.operaciones,
    };
  }

  static desdeRegistro(r: {
    medio: string;
    esperado: number;
    declarado: number | null;
    operaciones?: number | null;
  }): LineaDeCierre {
    return LineaDeCierre.crear({
      medio: r.medio as MedioDeCierre,
      esperado: Money.desdePesos(r.esperado),
      declarado: r.declarado === null ? null : Money.desdePesos(r.declarado),
      operaciones: r.operaciones ?? null,
    });
  }
}
