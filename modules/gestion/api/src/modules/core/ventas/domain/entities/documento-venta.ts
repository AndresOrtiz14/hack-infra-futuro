import { AggregateRoot } from '@shared/domain/aggregate-root';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { EstadoComprobante } from '../value-objects/estado-comprobante.vo';
import { TotalesComprobante } from '../value-objects/totales-comprobante.vo';
import { ActualizarLineaVenta, LineaVenta } from './linea-venta.entity';
import { 
  LineaNoEncontradaException, 
  ComprobanteNoEditableException, 
  ComprobanteSinLineasException, 
  ComprobanteCongeladoException, 
  ComprobanteNoRechazableException, 
  DemasiadasLineasParaElSiiException,
} from '../../ventas.exceptions';

/**
 * Cuántos renglones (`Detalle`) acepta el SII en una factura, nota de crédito
 * o nota de débito (DTE_v10.xsd). La boleta acepta 1.000.
 */
export const MAXIMO_DE_LINEAS_EN_FACTURA_Y_NOTAS = 60;

export interface DocumentoVentaProps {
  fecha: Date;
  lineas: LineaVenta[];
  estado: EstadoComprobante;
  correlativo: number | null;
  folio: number | null;
}

export abstract class DocumentoVenta<Props extends DocumentoVentaProps> extends AggregateRoot<Props> {
  
  get fecha(): Date {
    return this.props.fecha;
  }

  get lineas(): ReadonlyArray<LineaVenta> {
    return [...this.props.lineas];
  }

  get estado(): EstadoComprobante {
    return this.props.estado;
  }

  get correlativo(): number | null {
    return this.props.correlativo;
  }

  get folio(): number | null {
    return this.props.folio;
  }

  totales(): TotalesComprobante {
    return TotalesComprobante.desdeItems(this.props.lineas);
  }

  agregarLinea(linea: LineaVenta): void {
    this.asegurarBorrador();
    this.props.lineas.push(linea);
  }

  quitarLinea(lineaId: UniqueEntityId): void {
    this.asegurarBorrador();
    const indice = this.props.lineas.findIndex((l) => l.id.equals(lineaId));
    if (indice === -1) {
      throw new LineaNoEncontradaException(lineaId.toString());
    }
    this.props.lineas.splice(indice, 1);
  }

  actualizarLinea(lineaId: UniqueEntityId, cambios: ActualizarLineaVenta): void {
    this.asegurarBorrador();
    const linea = this.props.lineas.find((l) => l.id.equals(lineaId));
    if (linea === undefined) {
      throw new LineaNoEncontradaException(lineaId.toString());
    }
    linea.actualizar(cambios);
  }

  congelar(folio: number): void {
    if (!this.props.estado.esEmitida()) {
      throw new ComprobanteCongeladoException(this.id.toString());
    }
    this.props.estado = EstadoComprobante.CONGELADA;
    this.props.folio = folio;
  }

  rechazar(): void {
    if (!this.props.estado.esEmitida()) {
      throw new ComprobanteNoRechazableException(this.id.toString(), this.props.estado.codigo);
    }
    this.props.estado = EstadoComprobante.RECHAZADA;
  }

  protected asegurarBorrador(): void {
    if (!this.props.estado.esBorrador()) {
      throw this.excepcionNoEditable();
    }
  }

  protected excepcionNoEditable(): Error {
    return new ComprobanteNoEditableException(this.id.toString());
  }

  /**
   * QUE QUEPA EN EL DOCUMENTO DEL SII (01-12-2026). Con más de 60 renglones el
   * SII rechaza la factura o la nota, y el folio ya se gastó. Se pregunta al
   * emitir, antes de tomar el correlativo.
   */
  protected asegurarQueCabeEnElSii(documento: 'factura' | 'nota de crédito' | 'nota de débito'): void {
    if (this.props.lineas.length > MAXIMO_DE_LINEAS_EN_FACTURA_Y_NOTAS) {
      throw new DemasiadasLineasParaElSiiException(documento, this.props.lineas.length, MAXIMO_DE_LINEAS_EN_FACTURA_Y_NOTAS);
    }
  }

  protected asegurarConLineas(): void {
    if (this.props.lineas.length === 0) {
      throw new ComprobanteSinLineasException(this.id.toString());
    }
  }

  abstract clonar(): DocumentoVenta<any>;
  abstract anular(): void;
}
