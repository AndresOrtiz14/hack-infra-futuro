import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { EventPublisher } from '@shared/application/event-publisher';
import { DocumentoTributarioRepository } from '../../domain/repositories/documento-tributario.repository';
import { DteAceptadoNoSeReemiteException, SinCafVigenteException } from '../../fiscal.exceptions';
import { DocumentoTributario } from '../../domain/entities/documento-tributario.entity';
import { EmisorFiscal, ReceptorDte } from '../../domain/datos-dte-origen';
import { DatosEmisorPort } from '../../domain/ports/datos-emisor.port';

export interface OpcionesDeReemision {
  /**
   * Los datos del cliente corregidos. Es lo único que se puede corregir al
   * volver a mandar (decisión del 18-10): las líneas y los montos son los de
   * una venta que ya ocurrió.
   */
  receptor?: ReceptorDte | null;
}

export interface ReemitirDteOutput {
  dteId: string;
  folioNuevo: number;
  folioAnulado: number;
  estado: string;
}

/**
 * SALTAR FOLIO Y REEMITIR, la acción administrativa (punto 6.3 del plan).
 *
 * Se usa cuando el SII rechazó un documento y el caso tiene que volver a
 * intentarse (solo el rechazado: uno aceptado con reparos ya vale ante el SII
 * y se corrige con una nota de crédito, F4.9 del 01-12): el SII exige folio
 * distinto al reenviar un documento que ya conoce. El documento vuelve a
 * 'timbrado' con folio nuevo y el cron de sobres lo re-envía solo; el folio
 * quemado queda registrado para que el resumen diario (RCOF) lo declare.
 *
 * ES UNA DECISIÓN HUMANA, no un cron: reenviar sin corregir lo que el SII
 * observó es quemar otro folio para recibir el mismo veredicto. Por eso vive
 * en el controller de procesos y no en un lazo automático.
 *
 * SALE CON LOS DATOS DEL NEGOCIO DE HOY (29-11-2026). Si el SII rechazó por un
 * dato del negocio mal escrito y el dueño lo corrigió, el reenvío antes salía
 * igual con el guardado y volvía rechazado, quemando otro folio.
 */
export class ReemitirDteUseCase {
  constructor(
    private readonly documentos: DocumentoTributarioRepository,
    private readonly publisher: EventPublisher,
    private readonly ahora: () => Date = () => new Date(),
    /** Opcional para quien lo arma sin él (los tests de antes): sin él, sale con el emisor guardado. */
    private readonly emisorFiscal?: DatosEmisorPort,
  ) {}

  async execute(dteId: string, opciones: OpcionesDeReemision = {}): Promise<ReemitirDteOutput | null> {
    const documento = await this.documentos.buscarPorId(UniqueEntityId.desde(dteId));
    if (documento === null) {
      return null;
    }
    exigirQueNoEsteAceptado(documento);
    return this.reemitir(documento, opciones);
  }

  /**
   * LO MISMO, PARTIENDO DE LA VENTA: es lo que usa "Volver a enviar al SII" en
   * Mis ventas, que conoce la venta y no el documento. `null` si la venta no
   * tiene documento ante el SII.
   */
  async porOrigen(documentoOrigenId: string, opciones: OpcionesDeReemision = {}): Promise<ReemitirDteOutput | null> {
    const documento = await this.documentos.buscarPorOrigen(UniqueEntityId.desde(documentoOrigenId));
    if (documento === null) {
      return null;
    }
    exigirQueNoEsteAceptado(documento);
    return this.reemitir(documento, opciones);
  }

  private async reemitir(documento: DocumentoTributario, opciones: OpcionesDeReemision): Promise<ReemitirDteOutput> {

    // La guarda de estado vive en la entidad (`volverATimbrar`): si el
    // documento no está rechazado ni con reparos, esto lanza la transición
    // inválida con el detalle, que es más útil que un chequeo duplicado acá.
    const resultado = await this.documentos.reemitirConFolioNuevo(
      documento,
      this.ahora(),
      opciones.receptor ?? null,
      await this.emisorDeHoy(documento),
    );
    if (resultado === null) {
      throw new SinCafVigenteException(documento.tipoDte.codigo);
    }

    await this.publisher.publish([...resultado.caf.pullDomainEvents(), ...documento.pullDomainEvents()]);

    return {
      dteId: documento.id.toString(),
      folioNuevo: resultado.folio.valor,
      folioAnulado: resultado.folioAnulado,
      estado: documento.estado.codigo,
    };
  }

  /**
   * EL NEGOCIO DE HOY, EN EL LOCAL DE LA VENTA. El local (código ante el SII,
   * dirección y comuna) sale de quien está reenviando, y ese puede estar parado
   * en otro local: si no es el mismo de la venta, se dejan los del documento.
   */
  private async emisorDeHoy(documento: DocumentoTributario): Promise<EmisorFiscal | null> {
    if (this.emisorFiscal === undefined) {
      return null;
    }
    const hoy = await this.emisorFiscal.obtenerEmisor();
    const guardado = documento.datosOrigen.emisor;
    if ((hoy.codigoSucursalSii ?? null) === (guardado.codigoSucursalSii ?? null)) {
      return hoy;
    }
    return {
      ...hoy,
      codigoSucursalSii: guardado.codigoSucursalSii ?? null,
      direccionOrigen: guardado.direccionOrigen,
      comunaOrigen: guardado.comunaOrigen,
    };
  }
}

/**
 * LO ACEPTADO NO SE REEMITE, CON O SIN REPAROS (F4.9 del 01-12). Se mira
 * antes de pedir folio, con el mensaje que dice qué hacer: una nota de
 * crédito. La entidad lo vuelve a exigir dentro de la transacción.
 */
function exigirQueNoEsteAceptado(documento: DocumentoTributario): void {
  if (documento.estado.esAceptado()) {
    throw new DteAceptadoNoSeReemiteException(documento.estado.codigo === 'aceptado_con_reparos');
  }
}
