import { ValueObject } from '@shared/domain/value-object';
import { Money } from '@shared/domain/value-objects/money.vo';
import { LineaCompra } from '../entities/linea-compra.entity';

interface TotalesCompraProps {
  neto: Money;
  iva: Money;
  /**
   * Lo que la factura cobra aparte del neto y el IVA: el impuesto a las
   * bebidas. A mano, la suma del que pagó cada renglón.
   */
  otrosImpuestos: Money;
  total: Money;
}

/**
 * Totales derivados de una factura de compra (mismo patrón que TotalesVenta
 * de ventas, pero PROPIO de este módulo: los contextos no comparten sus
 * cálculos). El neto y el IVA se calculan y redondean POR ÍTEM y luego se
 * suman — así el total coincide con la suma de los renglones que se muestran.
 */
export class TotalesCompra extends ValueObject<TotalesCompraProps> {
  private constructor(props: TotalesCompraProps) {
    super(props);
  }

  static desdeItems(items: ReadonlyArray<LineaCompra>): TotalesCompra {
    let neto = Money.cero();
    let iva = Money.cero();
    let otrosImpuestos = Money.cero();
    for (const item of items) {
      neto = neto.sumar(item.neto());
      iva = iva.sumar(item.montoIva());
      // EL IMPUESTO A LAS BEBIDAS SE SUMA APARTE, nunca adentro del neto: el
      // IVA sale del neto solo. Los renglones ya traen su parte del total de
      // cada código (ver `calcularIlaDeLaCompra`), así que sumarlos da lo mismo
      // que dice la factura. Las compras a mano de antes no tenían, y suman 0.
      otrosImpuestos = otrosImpuestos.sumar(item.impuestoAdicional);
    }
    return new TotalesCompra({
      neto,
      iva,
      otrosImpuestos,
      total: neto.sumar(iva).sumar(otrosImpuestos),
    });
  }

  /**
   * LOS TOTALES QUE DECLARA EL DOCUMENTO DEL PROVEEDOR.
   *
   * Cuando la compra entra desde el XML, los totales son los que el proveedor
   * informó al SII: es lo que figura en su registro de compras y lo que se le
   * debe. Derivarlos de los renglones podría diferir en algún peso, porque el
   * IVA de la factura se calcula sobre el total y acá se calcula por renglón,
   * y en el libro de compras un peso de diferencia es un descuadre.
   */
  static delDocumento(totales: {
    neto: number;
    iva: number;
    otrosImpuestos: number;
    total: number;
  }): TotalesCompra {
    return new TotalesCompra({
      neto: Money.desdePesos(totales.neto),
      iva: Money.desdePesos(totales.iva),
      otrosImpuestos: Money.desdePesos(totales.otrosImpuestos),
      total: Money.desdePesos(totales.total),
    });
  }

  get neto(): Money {
    return this.props.neto;
  }

  get iva(): Money {
    return this.props.iva;
  }

  get otrosImpuestos(): Money {
    return this.props.otrosImpuestos;
  }

  get total(): Money {
    return this.props.total;
  }
}
