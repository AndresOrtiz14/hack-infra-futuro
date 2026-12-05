import { DomainEvent } from '@shared/domain/domain-event';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { EventPublisher } from '@shared/application/event-publisher';
import { DocumentoTributario } from '../../domain/entities/documento-tributario.entity';
import { CafRepository } from '../../domain/repositories/caf.repository';
import { DocumentoTributarioRepository } from '../../domain/repositories/documento-tributario.repository';
import { TipoDte } from '../../domain/value-objects/tipo-dte.vo';

import { DatosDteOrigen } from '../../domain/datos-dte-origen';
import { DatosEmisorPort } from '../../domain/ports/datos-emisor.port';
import { actividadesEconomicasCaben } from '../../domain/preparacion-fiscal';
import {
  DatosEmisorInvalidosException,
  FolioDeLaCajaNoValeException,
  SinCafVigenteException,
  ReferenciaDteNoResueltaException,
} from '../../fiscal.exceptions';
import { FoliosDeLaCajaRepository } from '../../domain/repositories/folios-de-la-caja.repository';

export interface EmitirDteParaVentaInput {
  documentoOrigenId: string;
  documentoReferenciaId?: string;
  /**
   * El despacho (remito) que factura esta venta. Si salió con guía de despacho
   * electrónica, la factura la referencia (`TpoDocRef` 52, su folio y su
   * fecha). Si la guía fue interna, no hay nada que referenciar ante el SII.
   */
  guiaOrigenId?: string;
  tipoDteCodigo: number;
  datosOrigen: DatosDteOrigen;
  hoy: Date;
}

export interface EmitirDteParaVentaOutput {
  dteId: string;
  tipoDte: number;
  folio: number;
  estado: string;
  trackId: string;
}

/**
 * Track G1: este use case quedó DESCOLAPSADO a la parte SÍNCRONA del flujo —
 * reserva folio + timbra + persiste, nada más. Antes (antes de G1) también
 * enviaba el sobre y consultaba el veredicto en la misma llamada, algo
 * irreal contra el SII de verdad (los tiempos de respuesta son minutos/horas,
 * no milisegundos — ver docs/arquitectura.md, deuda técnica ítem 7). Lo que sigue después
 * de "timbrado" corre en dos crons separados:
 * - `EnviarSobresPendientesUseCase` — toma los DTE "timbrado, no enviado"
 *   (`documentos.pendientesDeEnvio()`) y los manda al proveedor.
 * - `ConsultarVeredictosPendientesUseCase` (ya existía) — hace polling de
 *   `TrackId` para los DTE "enviado, sin veredicto" y cierra el ciclo.
 *
 * Certificado/firma/envío ya NO se resuelven acá — ese trabajo se movió a
 * `EnviarSobresPendientesUseCase`, que es quien de verdad necesita firmar y
 * enviar. Este use case solo necesita el CAF (para el folio) y el emisor
 * fiscal (para completar `datosOrigen.emisor`).
 */
export class EmitirDteParaVentaUseCase {
  constructor(
    private readonly cafs: CafRepository,
    private readonly documentos: DocumentoTributarioRepository,
    private readonly publisher: EventPublisher,
    private readonly emisorFiscal: DatosEmisorPort,
    /**
     * Los folios que se apartó la caja instalada (30-10-2026). Opcional para
     * no romper a quien arma el caso de uso sin él (los tests de antes): sin
     * él, toda venta pide su folio como siempre.
     */
    private readonly foliosDeLaCaja?: FoliosDeLaCajaRepository,
  ) {}

  async execute(input: EmitirDteParaVentaInput): Promise<EmitirDteParaVentaOutput> {
    const tipoDte = TipoDte.desdeCodigo(input.tipoDteCodigo);
    const origenId = UniqueEntityId.desde(input.documentoOrigenId);

    const yaEmitido = await this.documentos.buscarPorOrigen(origenId);
    if (yaEmitido !== null) {
      return this.salida(yaEmitido);
    }

    // LA BOLETA QUE LA CAJA YA IMPRIMIÓ CON SU FOLIO. Ese número se descontó
    // del lote cuando la caja lo apartó, así que acá no se pide otro: se usa
    // ese. Y no se pregunta si queda un lote vigente con saldo, porque el
    // bloque de la caja pudo haberse llevado los últimos.
    const deLaCaja =
      this.foliosDeLaCaja === undefined
        ? null
        : await this.foliosDeLaCaja.deLaVenta(input.documentoOrigenId);
    if (deLaCaja !== null && deLaCaja.tipoDte !== tipoDte.codigo) {
      throw new FolioDeLaCajaNoValeException(
        `La venta quedó con el folio ${deLaCaja.folio} de la caja, que es de otro tipo de boleta, así que no se emitió.`,
      );
    }
    if (deLaCaja === null) {
      const caf = await this.cafs.cafVigentePara(tipoDte, input.hoy);
      if (caf === null) {
        throw new SinCafVigenteException(input.tipoDteCodigo);
      }
    }

    input.datosOrigen.emisor = await this.emisorFiscal.obtenerEmisor();

    // LA FACTURA NO SALE CON ACTIVIDADES QUE EL SII NO ACEPTA (01-12-2026).
    // Factura, notas y guía llevan `Acteco`, y con más de 4 códigos o uno de
    // más de 6 cifras el SII las rechaza todas. Se frena ANTES de tomar folio:
    // el reintento sale bien cuando el dueño elige sus 4 actividades. La
    // boleta no las lleva, así que sigue saliendo.
    const actividades = input.datosOrigen.emisor.actividadEconomica ?? [];
    if (!tipoDte.esBoleta() && actividades.length > 0 && !actividadesEconomicasCaben(actividades)) {
      throw new DatosEmisorInvalidosException(
        'el SII acepta hasta 4 códigos de actividad económica, de hasta 6 cifras; elige los principales de tu negocio ' +
          'y la factura sale sola',
      );
    }

    if (input.documentoReferenciaId && input.datosOrigen.referencia) {
      const dteOriginal = await this.documentos.buscarPorOrigen(UniqueEntityId.desde(input.documentoReferenciaId));
      if (!dteOriginal || !dteOriginal.folio || !dteOriginal.estado.esAceptado()) {
        throw new ReferenciaDteNoResueltaException(input.documentoReferenciaId);
      }
      input.datosOrigen.referencia.folioReferencia = dteOriginal.folio.valor;
      input.datosOrigen.referencia.tipoDteReferencia = dteOriginal.tipoDte.codigo;
    }

    if (input.guiaOrigenId && !input.datosOrigen.referencia) {
      const guia = await this.documentos.buscarPorOrigen(UniqueEntityId.desde(input.guiaOrigenId));
      if (guia !== null && guia.tipoDte.codigo === TipoDte.GUIA_DESPACHO.codigo && guia.folio && !guia.estado.esRechazado()) {
        input.datosOrigen.referencia = {
          tipoDocumento: String(TipoDte.GUIA_DESPACHO.codigo),
          numero: guia.folio.valor,
          fecha: new Date(guia.datosOrigen.fechaEmision),
          motivo: null,
          // Sin `CodRef`: no corrige nada, solo dice qué guía cubre.
          codigoReferencia: 0,
          folioReferencia: guia.folio.valor,
          tipoDteReferencia: TipoDte.GUIA_DESPACHO.codigo,
        };
      }
    }

    const documento = DocumentoTributario.crear({ tipoDte, documentoOrigenId: origenId, datosOrigen: input.datosOrigen });
    // Track F5: la asignación real del folio (leer-mutar-guardar el CAF) y el
    // guardado del documento timbrado van en UNA transacción (lock de fila en
    // el adapter TypeORM): dos emisiones concurrentes nunca reciben el mismo
    // folio, y un crash entre folio y documento ya no quema el folio — antes
    // eran dos operaciones sueltas y ese hueco dejaba un salto de numeración
    // que había que explicarle al SII. El chequeo de arriba (`cafVigentePara`)
    // solo evita el costo de armar el documento si no hay NINGÚN CAF vigente;
    // si la disponibilidad cambió justo en el medio (carrera real), este método
    // puede devolver `null` igual y se lanza la misma excepción.
    const asignacion =
      deLaCaja === null
        ? await this.documentos.timbrarYGuardarAtomico(documento, tipoDte, input.hoy)
        : await this.documentos.timbrarConFolioDeLaCaja(documento, deLaCaja, input.hoy);
    if (asignacion === null) {
      throw new SinCafVigenteException(input.tipoDteCodigo);
    }

    // Los eventos de dominio del CAF (`caf.folio_asignado`, `caf.por_vencer`) quedaron
    // registrados en la instancia que devolvió `asignarFolioAtomico` (la que de verdad
    // mutó y se guardó), NO en `caf` (la del chequeo temprano, que nunca se tocó).
    const eventos: DomainEvent[] = [
      ...asignacion.caf.pullDomainEvents(),
      ...documento.pullDomainEvents(),
    ];
    await this.publisher.publish(eventos);

    return this.salida(documento);
  }

  private salida(documento: DocumentoTributario): EmitirDteParaVentaOutput {
    return {
      dteId: documento.id.toString(),
      tipoDte: documento.tipoDte.codigo,
      folio: documento.folio ? documento.folio.valor : 0,
      estado: documento.estado.codigo,
      trackId: documento.trackId ? documento.trackId.valor : '',
    };
  }
}
