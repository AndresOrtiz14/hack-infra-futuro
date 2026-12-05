import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { Money } from '@shared/domain/value-objects/money.vo';
import { NotaCreditoAnulada } from '../events/nota-credito-anulada.event';
import { LoQueVuelveAlStock, NotaCreditoEmitida } from '../events/nota-credito-emitida.event';
import { DocumentoVenta, DocumentoVentaProps } from './documento-venta';
import { EstadoComprobante } from '../value-objects/estado-comprobante.vo';
import { ReceptorFiscal } from '../value-objects/receptor-fiscal.vo';
import { CodigoReferenciaSii } from '../value-objects/codigo-referencia-sii.vo';
import { FormaPago } from '../value-objects/forma-pago.vo';
import { ReferenciaComprobante, construirSnapshotFiscal } from '../snapshot-fiscal';
import { LineaVenta } from './linea-venta.entity';
import { 
  MotivoVacioException,
  FormaDevolucionInvalidaException,
  NotaCreditoNoEditableException, 
  NotaCreditoExcedeComprobanteException, 
  NotaCreditoNoAnulableException, 
  NotaCreditoNoClonableException, 
  NotaCreditoRechazadaNoSeCopiaException,
  NumeroDocumentoInvalidoException 
} from '../../ventas.exceptions';

/**
 * Cómo se le devolvió la plata al cliente. NO es dato fiscal (el DTE 61 no lo
 * lleva): es operativo, y viaja igual porque tesorería lo necesita para saber
 * de dónde sale la plata. Hacer dos cosas sería devolverle el doble.
 *
 * - 'efectivo': sale del cajón.
 * - 'tarjeta': se anuló el cobro en la máquina, con la misma tarjeta. Sale de
 *   la cuenta donde entró el cobro, no del cajón.
 * - 'a_favor': no sale plata; le queda saldo a favor.
 */
export type FormaDevolucion = 'efectivo' | 'tarjeta' | 'a_favor';

const FORMAS_DEVOLUCION: readonly FormaDevolucion[] = ['efectivo', 'tarjeta', 'a_favor'];

export interface NotaCreditoProps extends DocumentoVentaProps {
  comprobanteId: UniqueEntityId;
  motivo: string;
  codRef: CodigoReferenciaSii;
  formaDevolucion: FormaDevolucion;
}

export interface CrearNotaCredito {
  comprobanteId: UniqueEntityId;
  motivo: string;
  fecha: Date;
  lineas?: LineaVenta[];
  codRef?: CodigoReferenciaSii;
  /** Por defecto 'a_favor': es el comportamiento que había antes de que esto existiera. */
  formaDevolucion?: FormaDevolucion;
}

export class NotaCredito extends DocumentoVenta<NotaCreditoProps> {
  private constructor(props: NotaCreditoProps, id?: UniqueEntityId) {
    super(props, id);
  }

  static crear(datos: CrearNotaCredito): NotaCredito {
    if (typeof datos.motivo !== 'string' || datos.motivo.trim() === '') {
      throw new MotivoVacioException();
    }
    const formaDevolucion = datos.formaDevolucion ?? 'a_favor';
    if (!FORMAS_DEVOLUCION.includes(formaDevolucion)) {
      throw new FormaDevolucionInvalidaException(String(formaDevolucion));
    }
    return new NotaCredito({
      comprobanteId: datos.comprobanteId,
      motivo: datos.motivo.trim(),
      fecha: datos.fecha,
      lineas: [...(datos.lineas ?? [])],
      estado: EstadoComprobante.BORRADOR,
      correlativo: null,
      folio: null,
      codRef: datos.codRef ?? CodigoReferenciaSii.corrigeMontos(),
      formaDevolucion,
    });
  }

  static desdePersistencia(props: NotaCreditoProps, id: UniqueEntityId): NotaCredito {
    return new NotaCredito({ ...props, lineas: [...props.lineas] }, id);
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

  get formaDevolucion(): FormaDevolucion {
    return this.props.formaDevolucion;
  }

  emitir(
    correlativo: number,
    totalOriginal: Money,
    yaAcreditado: Money,
    receptor: ReceptorFiscal,
    referencia: ReferenciaComprobante,
    fechaEmision: Date = new Date(),
    /** Lo que vuelve al stock de cada renglón, para inventario (ver `LoQueVuelveAlStock`). */
    alStock?: LoQueVuelveAlStock,
  ): void {
    this.asegurarBorrador();
    this.asegurarConLineas();
    if (!Number.isInteger(correlativo) || correlativo <= 0) {
      throw new NumeroDocumentoInvalidoException(correlativo);
    }
    // La nota de un ticket no va al SII (fiscal la ignora): no tiene tope.
    if (referencia.tipoDocumento !== 'ticket') {
      this.asegurarQueCabeEnElSii('nota de crédito');
    }
    const totalPropio = this.totales().total;
    if (totalPropio.sumar(yaAcreditado).esMayorQue(totalOriginal)) {
      throw new NotaCreditoExcedeComprobanteException(totalPropio, yaAcreditado, totalOriginal);
    }
    this.props.estado = EstadoComprobante.EMITIDA;
    this.props.correlativo = correlativo;
    this.props.fecha = fechaEmision;
    this.record(
      new NotaCreditoEmitida(
        this.id.toString(),
        this.props.comprobanteId.toString(),
        correlativo,
        this.props.motivo,
        { ...referencia, codRef: this.props.codRef.valor },
        this.props.formaDevolucion,
        construirSnapshotFiscal({ 
          fecha: this.props.fecha, 
          receptor, 
          lineas: this.props.lineas,
          formaPago: FormaPago.credito()
        }),
        alStock,
      ),
    );
  }

  /**
   * UNA NOTA DE CRÉDITO NO SE COPIA (S15 y #2, auditoría del 12-11-2026).
   *
   * La única que se podía copiar era la rechazada, y esa ya devolvió la plata y
   * la mercadería al emitirse: el rechazo del SII no deshace nada. La copia es
   * otra nota, con otro id, así que tesorería e inventario volvían a devolver,
   * y además salía "a favor" aunque la original fuera en efectivo. Lo que va es
   * volver a mandar la MISMA nota al SII (`volverAEsperarAlSii`), que no repite
   * nada porque la plata y el stock se mueven una vez por nota.
   */
  clonar(): NotaCredito {
    if (this.props.estado.esRechazada()) {
      throw new NotaCreditoRechazadaNoSeCopiaException();
    }
    throw new NotaCreditoNoClonableException(this.id.toString(), this.props.estado.codigo);
  }

  /**
   * LA NOTA VOLVIÓ A SALIR AL SII (`dte.reemitido`): deja de estar rechazada y
   * vuelve a esperar el veredicto, igual que la venta. Sin esto el SII la
   * aceptaba y acá seguía rechazada. `false` si no estaba rechazada (no hace nada).
   */
  volverAEsperarAlSii(): boolean {
    if (!this.props.estado.esRechazada()) {
      return false;
    }
    this.props.estado = EstadoComprobante.EMITIDA;
    return true;
  }

  /**
   * ¿Esta nota ya devolvió la plata y la mercadería? Toda la que se emitió alguna
   * vez, aunque después el SII la rechazara o se anulara: nada de eso se deshace.
   * Es lo que cuenta contra el tope de la venta (RN-12).
   */
  yaDevolvio(): boolean {
    return this.props.correlativo !== null;
  }

  protected override excepcionNoEditable(): Error {
    return new NotaCreditoNoEditableException(this.id.toString());
  }

  anular(): void {
    if (!this.props.estado.esBorrador() && !this.props.estado.esRechazada()) {
      throw new NotaCreditoNoAnulableException(this.id.toString(), this.props.estado.codigo);
    }
    this.props.estado = EstadoComprobante.ANULADA;
    
    const num = this.props.correlativo ?? 0;
    this.record(
      new NotaCreditoAnulada(this.id.toString(), this.props.comprobanteId.toString(), num),
    );
  }
}
