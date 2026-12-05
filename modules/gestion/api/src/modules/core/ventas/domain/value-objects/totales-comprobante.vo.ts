import { ValueObject } from '@shared/domain/value-object';
import { Money } from '@shared/domain/value-objects/money.vo';
import { TasaIva } from '@shared/domain/value-objects/tasa-iva.vo';
import { LineaVenta } from '../entities/linea-venta.entity';

export interface TotalesComprobanteProps {
  netoGravado: Money;
  exento: Money;
  iva: Money;
  total: Money;
}

/**
 * Totales de un documento de venta, SIEMPRE derivados de sus ítems — nunca
 * se almacenan sueltos ni se editan a mano (RN-05).
 *
 * Semántica portada de `core/domain/calculos.py` (referencia Django en
 * producción): los ítems se parten en base EXENTA y base GRAVADA al 19%
 * (IVA chileno único), el IVA es el 19% del neto gravado redondeado al peso,
 * y el total = neto gravado + exento + IVA.
 */
export class TotalesComprobante extends ValueObject<TotalesComprobanteProps> {
  private constructor(props: TotalesComprobanteProps) {
    super(props);
  }

  static desdeItems(lineas: ReadonlyArray<LineaVenta>): TotalesComprobante {
    let netoGravado = Money.cero();
    let netoGravadoLegacy = Money.cero();
    let exento = Money.cero();
    let ivaLineasBrutas = Money.cero();
    for (const linea of lineas) {
      if (linea.esExento()) {
        exento = exento.sumar(linea.subtotal());
      } else {
        netoGravado = netoGravado.sumar(linea.subtotal());
        if (linea.esBruto()) {
          // Modo bruto: el IVA viene definido por la línea (bruto − neto),
          // así neto + IVA reproduce EXACTO el precio de góndola × cantidad.
          ivaLineasBrutas = ivaLineasBrutas.sumar(linea.ivaLinea());
        } else {
          netoGravadoLegacy = netoGravadoLegacy.sumar(linea.subtotal());
        }
      }
    }
    const iva = TasaIva.IVA_19.montoIvaSobre(netoGravadoLegacy).sumar(ivaLineasBrutas);
    const total = netoGravado.sumar(exento).sumar(iva);
    return new TotalesComprobante({ netoGravado, exento, iva, total });
  }

  /** Base gravada al 19% (suma de subtotales de ítems gravados). */
  get netoGravado(): Money {
    return this.props.netoGravado;
  }

  /** Base exenta (suma de subtotales de ítems exentos). */
  get exento(): Money {
    return this.props.exento;
  }

  /** IVA 19% sobre el neto gravado, redondeado al peso. */
  get iva(): Money {
    return this.props.iva;
  }

  /** Total del documento: neto gravado + exento + IVA. */
  get total(): Money {
    return this.props.total;
  }

  /**
   * Mismo bug que `Money.toJSON()`: sin esto, `JSON.stringify` serializa el
   * `props` privado en vez de un objeto plano. `TotalesComprobante` viaja
   * dentro del `SnapshotFiscal` de `comprobante.emitido`/notas y el handler
   * de `fiscal` lee `snapshot.totales.netoGravado.pesos` etc. directo, así
   * que debe sobrevivir el round-trip del outbox. Cada campo es a su vez un
   * `Money` con su propio `toJSON()`, así que `JSON.stringify` los resuelve
   * en cascada.
   */
  toJSON(): TotalesComprobanteProps {
    return { ...this.props };
  }
}
