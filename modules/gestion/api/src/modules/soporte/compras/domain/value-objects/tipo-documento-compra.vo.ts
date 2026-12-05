import { ValueObject } from '@shared/domain/value-object';
import { TipoDocumentoCompraInvalidoException } from '../../compras.exceptions';

export type CodigoTipoDocumentoCompra = 'factura' | 'factura_exenta' | 'boleta' | 'sin_documento' | 'nota_credito';

interface TipoDocumentoCompraProps {
  codigo: CodigoTipoDocumentoCompra;
}

/**
 * CON QUÉ PAPEL LLEGÓ LA MERCADERÍA.
 *
 * Existe por la verdulería: vuelve de la feria a las seis de la mañana con un
 * cajón de tomates y una boleta arrugada, o con nada. Hasta acá el sistema
 * exigía factura con folio, así que esa compra no se podía registrar y el
 * negocio quedaba sin su costo real. Sin costo, el margen que muestra el precio
 * del día es un número inventado, y esa es la pantalla por la que paga.
 *
 * LA DIFERENCIA NO ES COSMÉTICA: solo la factura da **crédito fiscal**. Lo que
 * se compra con boleta o sin papel es costo puro y NO va al registro de compras
 * del SII. Por eso el tipo manda sobre el IVA, y no al revés.
 */
export class TipoDocumentoCompra extends ValueObject<TipoDocumentoCompraProps> {
  static readonly FACTURA = new TipoDocumentoCompra({ codigo: 'factura' });
  /**
   * La factura exenta (tipo 34) es otro papel con su propia numeración: la
   * exenta 120 y la factura 120 del mismo proveedor son dos documentos. Con un
   * solo tipo, la segunda chocaba como "ya está cargada". Hoy solo la carga el
   * XML del proveedor.
   */
  static readonly FACTURA_EXENTA = new TipoDocumentoCompra({ codigo: 'factura_exenta' });
  static readonly BOLETA = new TipoDocumentoCompra({ codigo: 'boleta' });
  static readonly SIN_DOCUMENTO = new TipoDocumentoCompra({ codigo: 'sin_documento' });
  /**
   * La nota de crédito del proveedor (DTE 61): rebaja lo que se le debe, saca
   * del stock lo que se le devolvió y le resta al IVA crédito del mes. Va al
   * libro de compras con signo negativo.
   */
  static readonly NOTA_CREDITO = new TipoDocumentoCompra({ codigo: 'nota_credito' });

  private constructor(props: TipoDocumentoCompraProps) {
    super(props);
  }

  static desdeCodigo(codigo: string): TipoDocumentoCompra {
    if (codigo === 'factura') return TipoDocumentoCompra.FACTURA;
    if (codigo === 'factura_exenta') return TipoDocumentoCompra.FACTURA_EXENTA;
    if (codigo === 'boleta') return TipoDocumentoCompra.BOLETA;
    if (codigo === 'sin_documento') return TipoDocumentoCompra.SIN_DOCUMENTO;
    if (codigo === 'nota_credito') return TipoDocumentoCompra.NOTA_CREDITO;
    throw new TipoDocumentoCompraInvalidoException(codigo);
  }

  get codigo(): CodigoTipoDocumentoCompra {
    return this.props.codigo;
  }

  /**
   * Solo la factura va al registro de compras y permite recuperar el IVA. La
   * exenta no trae IVA, pero también va al registro.
   */
  /** Va al libro de compras con su IVA: la factura suma, la nota de crédito resta. */
  daCreditoFiscal(): boolean {
    return this.props.codigo === 'factura' || this.props.codigo === 'factura_exenta' || this.props.codigo === 'nota_credito';
  }

  esNotaDeCredito(): boolean {
    return this.props.codigo === 'nota_credito';
  }

  /**
   * Solo la factura exige folio.
   *
   * La boleta de la feria a veces trae número y a veces no, y "sin documento"
   * por definición no tiene. Inventar un folio para llenar el campo sería peor
   * que dejarlo vacío: ensucia el libro con papeles que no existen.
   */
  exigeFolio(): boolean {
    return this.daCreditoFiscal();
  }
}
