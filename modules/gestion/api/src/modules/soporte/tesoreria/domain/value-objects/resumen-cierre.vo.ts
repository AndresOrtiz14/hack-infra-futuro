import { ValueObject } from '@shared/domain/value-object';
import { Money } from '@shared/domain/value-objects/money.vo';
import { ResumenCierreInvalidoException } from '../../tesoreria.exceptions';

interface ResumenCierreProps {
  cobros: Money;
  egresos: Money;
  ventasDelDia: Money;
  saldoInicial: Money;
  saldoFinal: Money;
}

export interface CrearResumenCierreParams {
  cobros: Money;
  egresos: Money;
  ventasDelDia: Money;
  saldoInicial: Money;
  saldoFinal: Money;
}

/**
 * Foto inmutable del día de una cuenta al momento del cierre. Los montos
 * llegan CALCULADOS desde application/reporting (equivalente a la vista
 * `cierre_caja` del Django de referencia); el agregado CierreCaja solo los
 * congela — el dominio no re-agrega cobros ni egresos.
 *
 * Cobros/egresos/ventas son magnitudes (RN-17: no negativas); los saldos sí
 * pueden ser negativos (cuenta descubierta, RN-04). El `descuadre` queda
 * derivado y visible en vez de prohibido: un arqueo real a veces no cuadra.
 */
export class ResumenCierre extends ValueObject<ResumenCierreProps> {
  private constructor(props: ResumenCierreProps) {
    super(props);
  }

  static crear(params: CrearResumenCierreParams): ResumenCierre {
    if (params.cobros.esNegativo()) {
      throw new ResumenCierreInvalidoException('cobros', params.cobros);
    }
    if (params.egresos.esNegativo()) {
      throw new ResumenCierreInvalidoException('egresos', params.egresos);
    }
    if (params.ventasDelDia.esNegativo()) {
      throw new ResumenCierreInvalidoException('ventasDelDia', params.ventasDelDia);
    }
    return new ResumenCierre({ ...params });
  }

  get cobros(): Money {
    return this.props.cobros;
  }

  get egresos(): Money {
    return this.props.egresos;
  }

  get ventasDelDia(): Money {
    return this.props.ventasDelDia;
  }

  get saldoInicial(): Money {
    return this.props.saldoInicial;
  }

  get saldoFinal(): Money {
    return this.props.saldoFinal;
  }

  /**
   * Diferencia del arqueo: saldoFinal − (saldoInicial + cobros − egresos).
   * Cero si la caja cuadra; negativo = faltante, positivo = sobrante.
   */
  descuadre(): Money {
    const esperado = this.props.saldoInicial.sumar(this.props.cobros).restar(this.props.egresos);
    return this.props.saldoFinal.restar(esperado);
  }
}
