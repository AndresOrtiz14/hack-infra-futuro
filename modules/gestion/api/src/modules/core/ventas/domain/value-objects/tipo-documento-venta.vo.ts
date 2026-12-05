import { ValueObject } from '@shared/domain/value-object';
import { TipoDocumentoVentaInvalidoException } from '../../ventas.exceptions';



export type CodigoTipoDocumentoVenta = 'boleta' | 'factura' | 'ticket';

interface TipoDocumentoVentaProps {
  codigo: CodigoTipoDocumentoVenta;
}

/**
 * Tipo COMERCIAL del documento de venta: boleta (consumidor final) o
 * factura (con RUT del cliente, desglose de IVA). El vínculo fiscal con el
 * SII (tipo DTE 39/33, folio CAF, timbre) vive en el módulo fiscal — acá
 * solo se distingue el tipo para numeración y presentación.
 */
export class TipoDocumentoVenta extends ValueObject<TipoDocumentoVentaProps> {
  static readonly BOLETA = new TipoDocumentoVenta({ codigo: 'boleta' });
  static readonly FACTURA = new TipoDocumentoVenta({ codigo: 'factura' });
  static readonly TICKET = new TipoDocumentoVenta({ codigo: 'ticket' });

  private constructor(props: TipoDocumentoVentaProps) {
    super(props);
  }

  static desdeCodigo(codigo: string): TipoDocumentoVenta {
    if (codigo === 'boleta') {
      return TipoDocumentoVenta.BOLETA;
    }
    if (codigo === 'factura') {
      return TipoDocumentoVenta.FACTURA;
    }
    if (codigo === 'ticket') {
      return TipoDocumentoVenta.TICKET;
    }
    throw new TipoDocumentoVentaInvalidoException(codigo);
  }

  get codigo(): CodigoTipoDocumentoVenta {
    return this.props.codigo;
  }

  esBoleta(): boolean {
    return this.props.codigo === 'boleta';
  }

  esFactura(): boolean {
    return this.props.codigo === 'factura';
  }

  esTicket(): boolean {
    return this.props.codigo === 'ticket';
  }
}
