import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { diaChileno } from '@shared/domain/dia-chileno';
import { InMemoryRepository } from '@shared/infrastructure/in-memory-repository';
import { DocumentoTributario } from '../../../domain/entities/documento-tributario.entity';
import { DocumentoTributarioRepository } from '../../../domain/repositories/documento-tributario.repository';
import { CafRepository } from '../../../domain/repositories/caf.repository';
import { FolioAnuladoRepository } from '../../../domain/repositories/folio-anulado.repository';
import { EmisorFiscal, ReceptorDte } from '../../../domain/datos-dte-origen';
import { Caf } from '../../../domain/entities/caf.entity';
import { TipoDte } from '../../../domain/value-objects/tipo-dte.vo';
import { Folio } from '../../../domain/value-objects/folio.vo';
import { FolioDeLaCajaDeUnaVenta } from '../../../domain/repositories/folios-de-la-caja.repository';
import { FolioDeLaCajaNoValeException } from '../../../fiscal.exceptions';

/**
 * Implementación en memoria de `DocumentoTributarioRepository`. Guarda por id
 * (base tenant-aware); agrega el finder por documento comercial de origen y la
 * cola de pendientes de envío.
 */
export class InMemoryDocumentoTributarioRepository
  extends InMemoryRepository<DocumentoTributario>
  implements DocumentoTributarioRepository
{
  async buscarPorOrigen(documentoOrigenId: UniqueEntityId): Promise<DocumentoTributario | null> {
    return this.todos().find((d) => d.documentoOrigenId.equals(documentoOrigenId)) ?? null;
  }

  async pendientesDeEnvio(): Promise<DocumentoTributario[]> {
    // Más viejos primero (mismo contrato que el adapter TypeORM): sin
    // `timbradoEn` se trata como el más viejo de todos.
    return this.todos()
      .filter((d) => d.estado.esTimbrado())
      .sort((a, b) => (a.timbradoEn?.getTime() ?? 0) - (b.timbradoEn?.getTime() ?? 0));
  }

  /** Hasta cuándo está reclamado cada DTE (P6). Vive fuera del agregado, igual que la columna. */
  private readonly reclamadoHasta = new Map<string, Date>();

  /** Mismo TTL que el adapter real, para que la marca sirva de token del compare-and-swap. */
  private marcaDeReclamo(ahora: Date): Date {
    const ttlSeg = Number(process.env.FISCAL_RECLAMO_SOBRE_TTL_SEG ?? 300);
    return new Date(ahora.getTime() + ttlSeg * 1000);
  }

  /**
   * Mismo contrato que el adapter real (P6): lo reclamado deja de ser
   * elegible para un segundo lector hasta que se libere o venza el TTL. En
   * memoria no hay SKIP LOCKED que emular — un solo proceso, sin `await`
   * entre leer y marcar — pero la semántica visible es la misma: reclamo por
   * lote acotado, separado por envelope, y sin tocar lo que ya está reservado
   * en un sobre.
   */
  async reclamarPendientesDeEnvio(
    ahora: Date,
    opciones: { soloBoletas?: boolean; limite?: number } = {},
  ): Promise<DocumentoTributario[]> {
    const libres = (await this.pendientesDeEnvio())
      .filter((d) => d.sobreId === null)
      .filter((d) => opciones.soloBoletas === undefined || d.tipoDte.esBoleta() === opciones.soloBoletas)
      .filter((d) => {
        const hasta = this.reclamadoHasta.get(d.id.toString());
        return hasta === undefined || hasta.getTime() <= ahora.getTime();
      })
      .slice(0, Math.max(1, Math.floor(opciones.limite ?? Number.MAX_SAFE_INTEGER)));
    for (const documento of libres) {
      this.reclamadoHasta.set(documento.id.toString(), this.marcaDeReclamo(ahora));
    }
    return libres;
  }

  async renovarReclamo(
    documentos: DocumentoTributario[],
    reclamadoEn: Date,
    ahora: Date,
  ): Promise<string[]> {
    const esperada = this.marcaDeReclamo(reclamadoEn).getTime();
    const conservados: string[] = [];
    for (const documento of documentos) {
      const id = documento.id.toString();
      const actual = this.reclamadoHasta.get(id);
      // El compare-and-swap del adapter real: solo se renueva lo que sigue
      // teniendo el sello de esta corrida.
      if (actual === undefined || actual.getTime() !== esperada) {
        continue;
      }
      const enBase = await this.buscarPorId(documento.id);
      if (enBase === null || !enBase.estado.esTimbrado()) {
        continue;
      }
      this.reclamadoHasta.set(id, this.marcaDeReclamo(ahora));
      conservados.push(id);
    }
    return conservados;
  }

  async liberarReclamo(documentos: DocumentoTributario[]): Promise<void> {
    for (const documento of documentos) {
      this.reclamadoHasta.delete(documento.id.toString());
    }
  }

  async postergarEnvio(documentos: DocumentoTributario[], hasta: Date): Promise<void> {
    for (const documento of documentos) {
      const enBase = await this.buscarPorId(documento.id);
      if (enBase !== null && enBase.estado.esTimbrado()) {
        this.reclamadoHasta.set(documento.id.toString(), hasta);
      }
    }
  }

  async enviadosSinVeredicto(): Promise<DocumentoTributario[]> {
    return this.todos().filter((d) => d.estado.esEnviado());
  }

  async porSobre(sobreId: UniqueEntityId): Promise<DocumentoTributario[]> {
    return this.todos().filter((d) => d.sobreId !== null && d.sobreId.equals(sobreId));
  }

  primerFolioUsadoEntre(tipoDte: TipoDte, desde: number, hasta: number): Promise<number | null> {
    const usados = this.todos()
      .filter((d) => d.tipoDte.codigo === tipoDte.codigo && d.folio !== null)
      .map((d) => d.folio!.valor)
      .filter((f) => f >= desde && f <= hasta);
    return Promise.resolve(usados.length > 0 ? Math.min(...usados) : null);
  }

  async conFolioDelDiaChileno(dia: string): Promise<DocumentoTributario[]> {
    return this.todos()
      .filter((d) => d.folio !== null && diaChileno(d.datosOrigen.fechaEmision) === dia)
      .sort((a, b) => a.folio!.valor - b.folio!.valor);
  }

  /**
   * En memoria no hay transacción que compartir: se delega en el repo de CAFs
   * que el spec conecta con `usarCafs`. La atomicidad de verdad la prueba el
   * adapter TypeORM; acá alcanza con que el contrato se cumpla en orden.
   */
  usarCafs(cafs: CafRepository): void {
    this.cafs = cafs;
  }

  private cafs: CafRepository | null = null;

  async timbrarYGuardarAtomico(
    documento: DocumentoTributario,
    tipoDte: TipoDte,
    hoy: Date,
  ): Promise<{ caf: Caf; folio: Folio } | null> {
    if (this.cafs === null) {
      throw new Error('InMemoryDocumentoTributarioRepository: conecta el repo de CAFs con usarCafs() antes de timbrar');
    }
    const asignacion = await this.cafs.asignarFolioAtomico(tipoDte, hoy);
    if (asignacion === null) {
      return null;
    }
    documento.timbrar(asignacion.folio, hoy);
    await this.guardar(documento);
    return asignacion;
  }

  /**
   * Mismo contrato que el adapter real: el folio ya está descontado del lote
   * (lo apartó la caja), así que acá no se toca el contador. Hace de índice
   * único: un folio ya puesto en otro documento del mismo tipo no entra.
   */
  async timbrarConFolioDeLaCaja(
    documento: DocumentoTributario,
    folioDeLaCaja: FolioDeLaCajaDeUnaVenta,
    hoy: Date,
  ): Promise<{ caf: Caf; folio: Folio }> {
    if (this.cafs === null) {
      throw new Error(
        'InMemoryDocumentoTributarioRepository: conecta el repo de CAFs con usarCafs() antes de timbrar',
      );
    }
    const folio = Folio.crear(folioDeLaCaja.folio);
    const repetido = this.todos().some(
      (d) =>
        !d.id.equals(documento.id) &&
        d.tipoDte.codigo === documento.tipoDte.codigo &&
        d.folio?.valor === folio.valor,
    );
    if (repetido) {
      throw new FolioDeLaCajaNoValeException(
        `El folio ${folio.valor} ya está en otro documento, así que esta venta no se puede emitir con él.`,
      );
    }
    const caf = await this.cafs.cafParaFolio(documento.tipoDte, folio);
    if (caf === null || caf.id.toString() !== folioDeLaCaja.cafId) {
      throw new FolioDeLaCajaNoValeException(
        `El lote del folio ${folio.valor} ya no está cargado, así que no se puede emitir con él.`,
      );
    }
    documento.timbrar(folio, hoy);
    await this.guardar(documento);
    return { caf, folio };
  }

  usarFoliosAnulados(anulados: FolioAnuladoRepository): void {
    this.foliosAnulados = anulados;
  }

  private foliosAnulados: FolioAnuladoRepository | null = null;

  async reemitirConFolioNuevo(
    documento: DocumentoTributario,
    hoy: Date,
    receptor: ReceptorDte | null = null,
    emisor: EmisorFiscal | null = null,
  ): Promise<{ caf: Caf; folio: Folio; folioAnulado: number } | null> {
    if (this.cafs === null || this.foliosAnulados === null) {
      throw new Error(
        'InMemoryDocumentoTributarioRepository: conecta usarCafs() y usarFoliosAnulados() antes de reemitir',
      );
    }
    const estadoAnterior = documento.estado.codigo;
    const asignacion = await this.cafs.asignarFolioAtomico(documento.tipoDte, hoy);
    if (asignacion === null) {
      return null;
    }
    const quemado = documento.volverATimbrar(asignacion.folio, hoy, receptor, emisor);
    await this.guardar(documento);
    // Con el documento: así "el 4567 quedó anulado" se puede contar desde la venta.
    const anulado = {
      tipoDte: documento.tipoDte.codigo,
      folio: quemado.valor,
      dia: diaChileno(hoy),
      motivo: `reemision tras ${estadoAnterior}`,
      anuladoEn: hoy,
      dteId: documento.id.toString(),
    };
    await this.foliosAnulados.registrar(anulado);
    return { ...asignacion, folioAnulado: quemado.valor };
  }
}
