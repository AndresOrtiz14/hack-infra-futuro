import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { NotaDebitoAnulada } from '../events/nota-debito-anulada.event';
import { NotaDebitoEmitida } from '../events/nota-debito-emitida.event';
import { DocumentoVenta, DocumentoVentaProps } from './documento-venta';
import { EstadoComprobante } from '../value-objects/estado-comprobante.vo';
import { ReceptorFiscal } from '../value-objects/receptor-fiscal.vo';
import { CodigoReferenciaSii } from '../value-objects/codigo-referencia-sii.vo';
import { FormaPago } from '../value-objects/forma-pago.vo';
import { ReferenciaComprobante, construirSnapshotFiscal } from '../snapshot-fiscal';
import { LineaVenta } from './linea-venta.entity';
import { 
  MotivoVacioException, 
  NotaDebitoNoEditableException, 
  NotaDebitoNoAnulableException, 
  NotaDebitoNoClonableException, 
  NumeroDocumentoInvalidoException 
} from '../../ventas.exceptions';

export interface NotaDebitoProps extends DocumentoVentaProps {
  comprobanteId: UniqueEntityId;
  motivo: string;
  codRef: CodigoReferenciaSii;
}

export interface CrearNotaDebito {
  comprobanteId: UniqueEntityId;
  motivo: string;
  fecha: Date;
  lineas?: LineaVenta[];
  codRef?: CodigoReferenciaSii;
}

export class NotaDebito extends DocumentoVenta<NotaDebitoProps> {
  private constructor(props: NotaDebitoProps, id?: UniqueEntityId) {
    super(props, id);
  }

  static crear(datos: CrearNotaDebito): NotaDebito {
    if (typeof datos.motivo !== 'string' || datos.motivo.trim() === '') {
      throw new MotivoVacioException();
    }
    return new NotaDebito({
      comprobanteId: datos.comprobanteId,
      motivo: datos.motivo.trim(),
      fecha: datos.fecha,
      lineas: [...(datos.lineas ?? [])],
      estado: EstadoComprobante.BORRADOR,
      correlativo: null,
      folio: null,
      codRef: datos.codRef ?? CodigoReferenciaSii.corrigeMontos(),
    });
  }

  static desdePersistencia(props: NotaDebitoProps, id: UniqueEntityId): NotaDebito {
    return new NotaDebito({ ...props, lineas: [...props.lineas] }, id);
  }

  get comprobanteId(): UniqueEntityId {
    return this.props.comprobanteId;
  }

  get motivo(): string {
    return this.props.motivo;
  }

  get codRef(): CodigoReferenciaSii {
    return this.props.codRef;
  }

  emitir(
    correlativo: number,
    receptor: ReceptorFiscal,
    referencia: ReferenciaComprobante,
    fechaEmision: Date = new Date(),
    /** Cómo se pagó la venta original: viaja en el evento para la cuenta del cliente. */
    formaPagoDelOriginal?: string,
  ): void {
    this.asegurarBorrador();
    this.asegurarConLineas();
    if (!Number.isInteger(correlativo) || correlativo <= 0) {
      throw new NumeroDocumentoInvalidoException(correlativo);
    }
    // La nota de un ticket no va al SII (fiscal la ignora): no tiene tope.
    if (referencia.tipoDocumento !== 'ticket') {
      this.asegurarQueCabeEnElSii('nota de débito');
    }
    this.props.estado = EstadoComprobante.EMITIDA;
    this.props.correlativo = correlativo;
    this.props.fecha = fechaEmision;
    this.record(
      new NotaDebitoEmitida(
        this.id.toString(),
        this.props.comprobanteId.toString(),
        correlativo,
        this.props.motivo,
        { ...referencia, codRef: this.props.codRef.valor },
        construirSnapshotFiscal({ 
          fecha: this.props.fecha, 
          receptor, 
          lineas: this.props.lineas,
          formaPago: FormaPago.credito()
        }),
        formaPagoDelOriginal,
      ),
    );
  }

  clonar(): NotaDebito {
    if (!this.props.estado.esRechazada()) {
      throw new NotaDebitoNoClonableException(this.id.toString(), this.props.estado.codigo);
    }
    
    const lineasClonadas = this.props.lineas.map(l => 
      LineaVenta.crear({
        productoId: l.productoId ? UniqueEntityId.desde(l.productoId.toString()) : undefined,
        descripcion: l.descripcion,
        cantidad: l.cantidad,
        precioUnitario: l.precioUnitario,
        // El clon conserva el costo del momento: es la misma mercadería vendida
        // el mismo día, y perderlo dejaría el margen de ese documento en blanco.
        costoUnitario: l.costoUnitario,
        tasaIva: l.tasaIva,
        garantiaEnvase: l.esGarantiaDeEnvase(),
      })
    );

    return NotaDebito.crear({
      comprobanteId: UniqueEntityId.desde(this.props.comprobanteId.toString()),
      motivo: this.props.motivo,
      fecha: new Date(),
      lineas: lineasClonadas,
      codRef: this.props.codRef,
    });
  }

  protected override excepcionNoEditable(): Error {
    return new NotaDebitoNoEditableException(this.id.toString());
  }

  anular(): void {
    if (!this.props.estado.esBorrador() && !this.props.estado.esRechazada()) {
      throw new NotaDebitoNoAnulableException(this.id.toString(), this.props.estado.codigo);
    }
    this.props.estado = EstadoComprobante.ANULADA;
    
    const num = this.props.correlativo ?? 0;
    this.record(
      new NotaDebitoAnulada(this.id.toString(), this.props.comprobanteId.toString(), num),
    );
  }
}
