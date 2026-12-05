import { Injectable, OnModuleInit, Logger } from '@nestjs/common';
import { DomainEvent } from '@shared/domain/domain-event';
import { DomainEventBus } from '@shared/infrastructure/nest/domain-event-bus';
import { EmisionDelNegocioPort } from '../../domain/ports/emision-del-negocio.port';
import { EmitirDteParaVentaUseCase } from '../../application/dte/emitir-dte-para-venta.use-case';
import { DatosDteOrigen, EmisorFiscal } from '../../domain/datos-dte-origen';
import { precioYRebajaDeLaLinea } from '../../domain/renglon-del-documento';

interface MoneyDTO { pesos: number; }
interface RutDTO { valor: string; }

interface ReceptorFiscalDTO {
  rut: RutDTO;
  razonSocial: string | null;
  giro: string | null;
  direccion: string | null;
  comuna: string | null;
  ciudad: string | null;
}

interface TotalesComprobanteDTO {
  netoGravado: MoneyDTO;
  exento: MoneyDTO;
  iva: MoneyDTO;
  total: MoneyDTO;
}

interface LineaFiscalSnapshotDTO {
  numeroLinea: number;
  descripcion: string;
  cantidad: number;
  precioUnitario: MoneyDTO;
  montoLinea: MoneyDTO;
  exenta: boolean;
  unidadMedida: string;
  /** Opcionales: los eventos de antes del 24-10-2026 no los traen. */
  precioUnitarioBruto?: MoneyDTO | null;
  descuento?: MoneyDTO;
  garantiaEnvase?: boolean;
}

interface SnapshotFiscalDTO {
  fechaEmision: Date | string;
  afecto: boolean;
  receptor: ReceptorFiscalDTO;
  totales: TotalesComprobanteDTO;
  formaPago: { valor: string };
  lineas: LineaFiscalSnapshotDTO[];
}

interface ReferenciaComprobanteDTO {
  tipoDocumento: string;
  folioOriginal: number;
  fecha: Date | string;
  codRef: number;
}

interface ComprobanteEmitidoEvent extends DomainEvent {
  tipoDocumento: string;
  numero: number;
  snapshot: SnapshotFiscalDTO;
  /** El despacho (remito) que esta venta factura, si factura uno. */
  remitoOrigenId?: string | null;
}

interface NotaCreditoDebitoEmitidaEvent extends DomainEvent {
  comprobanteId: string;
  numero: number;
  motivo: string;
  referencia: ReferenciaComprobanteDTO;
  snapshot: SnapshotFiscalDTO;
}

@Injectable()
export class ComprobanteEmitidoHandler implements OnModuleInit {
  private readonly logger = new Logger(ComprobanteEmitidoHandler.name);

  constructor(
    private readonly bus: DomainEventBus,
    private readonly emitirDte: EmitirDteParaVentaUseCase,
    /**
     * Si ESTE negocio emite. Opcional para no romper a quien construye el
     * handler sin él (los tests): sin puerto, se comporta como antes.
     */
    private readonly emisionDelNegocio?: EmisionDelNegocioPort,
  ) {}

  /**
   * SI EL NEGOCIO NO EMITE, ACÁ SE TERMINA.
   *
   * El interruptor de la plataforma dice que hay servicio contratado; este dice
   * que este cliente en particular lo tiene encendido. Sin esto, el día que se
   * enciende la plataforma se ponen a emitir todos, incluidos los que no tienen
   * certificado ni folios: cada venta suya dejaría un reintento en el outbox
   * que no puede salir bien nunca, y un error de un trámite que nunca hicieron.
   */
  private async elNegocioEmite(origen: string): Promise<boolean> {
    if (this.emisionDelNegocio === undefined) {
      return true;
    }
    const encendida = await this.emisionDelNegocio.estaEncendida();
    if (!encendida) {
      this.logger.log(
        `El negocio no tiene encendida la emisión electrónica (Origen: ${origen}): se guarda la venta y no se emite.`,
      );
    }
    return encendida;
  }

  onModuleInit(): void {
    this.bus.subscribe('comprobante.emitido', (evento) =>
      this.manejarComprobante(evento as ComprobanteEmitidoEvent)
    );

    this.bus.subscribe('nota-credito.emitida', (evento) =>
      this.manejarNota(evento as NotaCreditoDebitoEmitidaEvent, 61)
    );

    this.bus.subscribe('nota-debito.emitida', (evento) =>
      this.manejarNota(evento as NotaCreditoDebitoEmitidaEvent, 56)
    );
  }

  private async manejarComprobante(evento: ComprobanteEmitidoEvent): Promise<void> {
    if (!(await this.elNegocioEmite(evento.aggregateId))) {
      return;
    }
    if (evento.tipoDocumento === 'ticket') {
      this.logger.log(`Documento de tipo ticket (Origen: ${evento.aggregateId}) ignorado por el módulo fiscal.`);
      return;
    }

    const afecta = evento.snapshot.afecto;
    let tipoDteCodigo = 33;
    if (evento.tipoDocumento === 'boleta') {
      tipoDteCodigo = afecta ? 39 : 41;
    } else {
      tipoDteCodigo = afecta ? 33 : 34;
    }

    const datosOrigen = this.traducirSnapshot(evento.snapshot, null);
    // LA FACTURA QUE CUBRE UNA GUÍA LA NOMBRA: el despacho salió con su guía
    // de despacho electrónica (DTE 52) y la factura de después dice cuál es.
    // El folio y la fecha los resuelve el caso de uso con la guía guardada.
    const guiaOrigenId = evento.tipoDocumento === 'boleta' ? undefined : evento.remitoOrigenId ?? undefined;
    await this.emitir(evento.aggregateId, tipoDteCodigo, datosOrigen, undefined, guiaOrigenId);
  }

  private async manejarNota(evento: NotaCreditoDebitoEmitidaEvent, tipoDteCodigo: number): Promise<void> {
    if (!(await this.elNegocioEmite(evento.aggregateId))) {
      return;
    }
    if (evento.referencia.tipoDocumento === 'ticket') {
      this.logger.log(`Nota (Origen: ${evento.aggregateId}) referenciando a un ticket ignorada por el módulo fiscal.`);
      return;
    }
    const codigoReferencia = evento.referencia.codRef;
    const referencia = {
      tipoDocumento: evento.referencia.tipoDocumento,
      numero: evento.referencia.folioOriginal,
      fecha: new Date(evento.referencia.fecha),
      motivo: evento.motivo,
      codigoReferencia,
      folioReferencia: null,
      tipoDteReferencia: null,
    };
    const datosOrigen = this.traducirSnapshot(evento.snapshot, referencia);
    await this.emitir(evento.aggregateId, tipoDteCodigo, datosOrigen, evento.comprobanteId);
  }

  private traducirSnapshot(
    snapshot: SnapshotFiscalDTO,
    referencia: DatosDteOrigen['referencia']
  ): Omit<DatosDteOrigen, 'emisor'> {
    let formaPago = 2;
    switch (snapshot.formaPago.valor) {
      case 'contado':
        formaPago = 1;
        break;
      case 'credito':
        formaPago = 2;
        break;
      case 'sin_costo':
        formaPago = 3;
        break;
    }

    return {
      fechaEmision: new Date(snapshot.fechaEmision),
      formaPago,
      receptor: {
        rut: snapshot.receptor.rut.valor,
        razonSocial: snapshot.receptor.razonSocial,
        giro: snapshot.receptor.giro,
        direccion: snapshot.receptor.direccion,
        comuna: snapshot.receptor.comuna,
        ciudad: snapshot.receptor.ciudad,
      },
      totales: {
        neto: snapshot.totales.netoGravado.pesos,
        exento: snapshot.totales.exento.pesos,
        iva: snapshot.totales.iva.pesos,
        total: snapshot.totales.total.pesos,
      },
      detalles: snapshot.lineas.map(linea => ({
        numeroLinea: linea.numeroLinea,
        nombre: linea.descripcion,
        cantidad: linea.cantidad,
        // EL PRECIO QUE SE COBRÓ, con sus decimales, y la rebaja en su campo:
        // así el precio por la cantidad menos la rebaja da el monto de la
        // línea, que es la cuenta que hace el SII (ver `renglon-del-documento`).
        ...precioYRebajaDeLaLinea({
          cantidad: linea.cantidad,
          precioUnitario: linea.precioUnitario.pesos,
          precioUnitarioBruto: linea.precioUnitarioBruto?.pesos ?? null,
          descuentoBruto: linea.descuento?.pesos ?? 0,
          monto: linea.montoLinea.pesos,
          exenta: linea.exenta,
        }),
        monto: linea.montoLinea.pesos,
        exenta: linea.exenta,
        unidadMedida: linea.unidadMedida,
        ...(linea.garantiaEnvase === true ? { garantiaEnvase: true } : {}),
      })),
      referencia,
    };
  }

  /**
   * Antes este método se
   * tragaba cualquier fallo con un `catch` mudo — el DTE simplemente no se
   * emitía y nadie se enteraba salvo por el log. Ahora SIEMPRE loguea (para
   * visibilidad inmediata) y además deja que el error se propague. Eso
   * importa porque este handler corre por DOS caminos (ver
   * `DomainEventBus`):
   * - Camino rápido (`publish()`, llamado por el caso de uso justo tras
   *   `guardar()`): la propia implementación de `publish()` atrapa la
   *   excepción y solo loguea — el comprobante igual quedó emitido, ver
   *   docs/arquitectura.md, sección "Bus de eventos". Cero cambio de comportamiento ahí.
   * - Camino del outbox (`publishStrict()`, llamado por
   *   `ProcesarOutboxPendienteUseCase`): acá la excepción SÍ se propaga hasta
   *   el poller, que la captura, incrementa `attempts`/`lastError` en la fila
   *   del outbox, y NO la marca publicada — así el evento se reintenta en la
   *   corrida siguiente en vez de perderse para siempre. Ese es el respaldo
   *   real que le faltaba a este handler.
   */
  private async emitir(documentoOrigenId: string, tipoDteCodigo: number, datosOrigenSinEmisor: Omit<DatosDteOrigen, 'emisor'>, documentoReferenciaId?: string, guiaOrigenId?: string): Promise<void> {
    try {
      // El use-case se encarga de estampar el Emisor
      await this.emitirDte.execute({
        documentoOrigenId,
        documentoReferenciaId,
        ...(guiaOrigenId ? { guiaOrigenId } : {}),
        tipoDteCodigo,
        datosOrigen: datosOrigenSinEmisor as DatosDteOrigen, // Temporary cast, use-case will complete it, or we fix the interface in use-case
        hoy: new Date(),
      });
    } catch (error) {
      this.logger.error(`Falló la emisión del DTE (Origen: ${documentoOrigenId})`, error instanceof Error ? error.stack : error);
      throw error;
    }
  }
}

