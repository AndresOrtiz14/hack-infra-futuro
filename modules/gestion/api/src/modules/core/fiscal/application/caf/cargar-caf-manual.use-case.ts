import { CafRepository } from '../../domain/repositories/caf.repository';
import { DocumentoTributarioRepository } from '../../domain/repositories/documento-tributario.repository';
import { TipoDte } from '../../domain/value-objects/tipo-dte.vo';
import { AmbienteSii } from '../../domain/value-objects/ambiente-sii.vo';
import { parsearCafXml } from '../../infrastructure/sii/caf-xml.parser';
import { Caf } from '../../domain/entities/caf.entity';
import {
  ArchivoCafNoReconocidoException,
  CafCargadoEnOtroNegocioException,
  CafChocaConOtroCargadoException,
  CafConFoliosYaUsadosException,
  CafDeOtroAmbienteException,
  CafDeOtroRutException,
  CafDeOtroTipoDteException,
  CafLlavePrivadaNoCalzaException,
  CafSinFirmaDelSiiException,
  CafVencidoAlCargarException,
} from '../../fiscal.exceptions';
import { IdentidadDelNegocioPort } from '../../domain/ports/identidad-del-negocio.port';
import { AmbienteDeEmisionPort } from '../../domain/ports/ambiente-de-emision.port';
import { FirmaDelSiiEnLosFoliosPort } from '../../domain/ports/firma-del-sii-en-los-folios.port';
import { DatosEmisorPort } from '../../domain/ports/datos-emisor.port';
import { IDK_DE_CERTIFICACION } from '../../domain/folios-de-prueba';
import { autorizacionDelCaf, datoDeLaAutorizacion } from '../../domain/autorizacion-del-caf';

/** La llave con que el SII firma los folios de producción (`<IDK>`). */
const IDK_DE_PRODUCCION = '300';

/** Qué pasó con la identidad del negocio al cargar este CAF. */
export interface ResultadoCargaCaf {
  /**
   * Queda siempre en `false`: desde el 19-10-2026 el CAF de otro RUT ya no se
   * carga, se rechaza con `CafDeOtroRutException`. Antes se guardaba igual y
   * solo se avisaba con este campo, pero la pantalla decía "ya tienes folios"
   * y cada venta gastaba un folio que el SII iba a rechazar. Se mantiene en la
   * respuesta para no romper a quien lo lee.
   */
  rutNoCoincide: boolean;
  /** El RUT que el SII escribió en el archivo, si lo trae. */
  rutEmisor: string | null;
}

/**
 * CARGA UN ARCHIVO DE FOLIOS BAJADO DEL SII.
 *
 * UN ARCHIVO EQUIVOCADO NO SE CARGA (24-10-2026). Guardado, el mostrador decía
 * "ya tienes folios" y cada documento salía rechazado o con un folio repetido.
 * Se revisa, en este orden, y cada rechazo dice qué está mal en palabras del
 * dueño:
 *
 *  1. que sea un archivo de folios (lo hace el parser) y del tipo elegido;
 *  2. que sea del SII en que está el negocio: pruebas (`IDK` 100) o de verdad
 *     (`IDK` 300);
 *  3. emitiendo de verdad (ver el módulo): que lo haya firmado el SII con su
 *     llave 100 o 300 y nadie lo haya tocado, y que traiga la llave privada
 *     que calza con la pública que firmó el SII (01-12-2026);
 *  4. que sea del RUT del emisor, el que va en cada boleta (desde el 19-10;
 *     del emisor y no de la ficha del negocio desde el 01-12);
 *  5. que no esté vencido (seis meses desde que el SII lo autorizó);
 *  6. que sus folios no se pisen con otro archivo cargado ni con documentos ya
 *     emitidos.
 *
 * Subir el MISMO archivo otra vez sigue siendo un no-op (P5), no un choque.
 *
 * Todos los datos del archivo salen de la autorización (`<DA>`), lo único que
 * firmó el SII (ver `autorizacionDelCaf`).
 */
export class CargarCafManualUseCase {
  constructor(
    private readonly cafs: CafRepository,
    /**
     * EL XML DEL SII NO DICE DE QUÉ AMBIENTE VIENE más que en su `IDK`. Lo
     * honesto es dónde estaba parada la plataforma cuando se subió: si el
     * negocio está probando, son folios de prueba; si ya emite de verdad, son
     * de verdad. Y si el `IDK` dice lo contrario, no se cargan.
     */
    private readonly ambiente: AmbienteDeEmisionPort,
    /**
     * EL RUT CON QUE SE COMPARA ES EL DEL EMISOR (01-12-2026): el que va en
     * cada boleta. Antes era el de la ficha del negocio, que puede no estar o
     * ser otro, y sin RUT en la ficha no se comparaba con nada.
     */
    private readonly emisor: DatosEmisorPort,
    /**
     * Opcional: sin él el CAF se carga igual y lo único que no pasa es que el
     * archivo confirme la identidad del negocio.
     */
    private readonly identidad?: IdentidadDelNegocioPort,
    /** Opcional: sin él no se revisa que los folios ya estén usados en documentos. */
    private readonly documentos?: DocumentoTributarioRepository,
    /** Opcional: sin él no se revisa la firma del SII (el modo simulado). */
    private readonly firmaDelSii?: FirmaDelSiiEnLosFoliosPort,
  ) {}

  async execute(xml: string, tipo: number, hoy: Date): Promise<ResultadoCargaCaf> {
    const parseado = parsearCafXml(xml);
    const tipoDte = TipoDte.desdeCodigo(tipo);

    if (parseado.tipoDteCodigo !== undefined && parseado.tipoDteCodigo !== tipoDte.codigo) {
      throw new CafDeOtroTipoDteException(parseado.tipoDteCodigo, tipoDte.codigo);
    }

    const ambiente = this.ambiente.actual();
    // El parser ya comprobó que hay una sola autorización.
    const idk = datoDeLaAutorizacion(autorizacionDelCaf(xml) ?? '', 'IDK');
    this.revisarAmbiente(idk, ambiente);

    // EMITIENDO DE VERDAD, SOLO LO QUE FIRMÓ EL SII (01-12-2026). Una llave
    // que no es la 100 ni la 300 ya no pasa sin revisar: bastaba cambiarle el
    // `<IDK>` a un archivo armado. Y sin la llave privada que calza con la
    // pública firmada por el SII, cada timbre sale con una llave que el SII
    // no reconoce.
    if (this.firmaDelSii !== undefined) {
      if (this.firmaDelSii.revisar(xml) !== 'valida') {
        throw new CafSinFirmaDelSiiException();
      }
      if (!this.firmaDelSii.llavePrivadaCalza(xml)) {
        throw new CafLlavePrivadaNoCalzaException();
      }
    }

    const caf = Caf.crear({
      tipoDte,
      ambiente,
      rango: parseado.rango,
      archivo: parseado.archivo,
      fechaAutorizacion: parseado.fechaAutorizacion,
    });

    // EL ARCHIVO VIENE FIRMADO POR EL SII y dice para qué RUT son los folios.
    // Es una prueba de identidad que llega antes que el primer documento
    // aceptado. Y se mira ANTES de guardar: folios de otro RUT no le sirven a
    // este negocio para nada, todo documento con ellos sale rechazado.
    //
    // TODO SE REVISA ANTES DE ESCRIBIR NADA (24-10-2026). Confirmar el RUT
    // escribe la identidad del negocio (la razón social que trae el archivo),
    // y se hacía antes de mirar el vencimiento y los choques: un archivo que
    // después se rechazaba alcanzaba a dejar su marca en la ficha. Ahora el RUT
    // se compara primero sin escribir, después el vencimiento y los choques, y
    // recién con el archivo aceptado se confirma la identidad.
    //
    // CON EL RUT DEL EMISOR, Y SIN RUT NO SE CARGA (01-12-2026). El que importa
    // es el que va en la boleta. Sin emisor el puerto lanza
    // `EmisorNoConfiguradoException`, y un archivo sin `<RE>` no se carga.
    const rutEmisor = parseado.rutEmisor ?? null;
    if (rutEmisor === null) {
      throw new ArchivoCafNoReconocidoException('no dice para qué RUT son los folios (<RE>)');
    }
    const delEmisor = (await this.emisor.obtenerEmisor()).rut;
    if (rutNormalizado(delEmisor) !== rutNormalizado(rutEmisor)) {
      throw new CafDeOtroRutException(rutEmisor, delEmisor);
    }

    if (caf.estaVencido(hoy)) {
      throw new CafVencidoAlCargarException(caf.fechaVencimiento());
    }

    await this.revisarQueNoChoque(caf);
    await this.revisarQueNoLoTengaOtroNegocio(caf, rutEmisor);

    if (this.identidad !== undefined) {
      const resultado = await this.identidad.confirmarConCaf(
        rutEmisor,
        parseado.razonSocialEmisor ?? null,
      );
      if (resultado === 'rut_no_coincide') {
        throw new CafDeOtroRutException(rutEmisor, await this.identidad.rutDelNegocio());
      }
    }

    // CARGAR EL MISMO ARCHIVO DOS VECES ES UN NO-OP (P5). El doble clic en
    // "Subir" (la respuesta tarda, el comerciante vuelve a apretar) creaba dos
    // lotes idénticos con saldo completo, y el segundo repartía otra vez los
    // folios del primero desde el folio 1: cada folio del rango terminaba en
    // dos documentos ante el SII. Un CAF es un documento del SII con identidad
    // propia (tipo + ambiente + rango): si ya estaba, se sigue con el que hay.
    await this.cafs.guardarNuevo(caf);

    return { rutNoCoincide: false, rutEmisor };
  }

  /**
   * El `IDK` del archivo dice qué llave del SII lo firmó: 100 la de pruebas,
   * 300 la de verdad. Uno que no es ninguno de los dos no se rechaza por esto
   * acá: emitiendo de verdad lo rechaza la revisión de la firma.
   */
  private revisarAmbiente(idk: string | undefined, ambiente: AmbienteSii): void {
    if (ambiente.equals(AmbienteSii.PRODUCCION) && idk === IDK_DE_CERTIFICACION) {
      throw new CafDeOtroAmbienteException(true);
    }
    if (ambiente.equals(AmbienteSii.CERTIFICACION) && idk === IDK_DE_PRODUCCION) {
      throw new CafDeOtroAmbienteException(false);
    }
  }

  /**
   * NINGÚN FOLIO DEL ARCHIVO PUEDE TENER YA DUEÑO: ni en otro archivo cargado
   * del mismo tipo (del ambiente activo, que es lo que lista el repositorio),
   * ni en un documento emitido. El mismo archivo exacto no choca: es el no-op
   * de arriba.
   */
  private async revisarQueNoChoque(caf: Caf): Promise<void> {
    const { desde, hasta } = caf.rango;
    const cargados = (await this.cafs.listar()).filter(
      (otro) => otro.tipoDte.codigo === caf.tipoDte.codigo && otro.ambiente.equals(caf.ambiente),
    );
    const identico = cargados.some((otro) => otro.rango.desde === desde && otro.rango.hasta === hasta);
    if (identico) {
      return;
    }
    const pisado = cargados.find((otro) => otro.rango.desde <= hasta && otro.rango.hasta >= desde);
    if (pisado !== undefined) {
      throw new CafChocaConOtroCargadoException(
        caf.tipoDte.codigo,
        { desde, hasta },
        { desde: pisado.rango.desde, hasta: pisado.rango.hasta },
      );
    }
    const usado = await this.documentos?.primerFolioUsadoEntre(caf.tipoDte, desde, hasta);
    if (usado !== undefined && usado !== null) {
      throw new CafConFoliosYaUsadosException(caf.tipoDte.codigo, usado);
    }
  }

  /**
   * NI EN OTRO NEGOCIO DEL MISMO RUT (01-12-2026, hallazgo F1.2). El SII
   * numera por RUT: si dos negocios con el mismo RUT cargan el mismo archivo,
   * los dos reparten los mismos folios y el SII rechaza los repetidos. Acá
   * también choca el mismo archivo exacto: en otro negocio no es un doble clic.
   */
  private async revisarQueNoLoTengaOtroNegocio(caf: Caf, rutEmisor: string): Promise<void> {
    const ajeno = await this.cafs.loteDeOtroNegocio(caf, rutEmisor);
    if (ajeno !== null) {
      throw new CafCargadoEnOtroNegocioException(caf.tipoDte.codigo, { desde: caf.rango.desde, hasta: caf.rango.hasta });
    }
  }
}

/** El RUT para comparar: sin puntos, sin espacios, sin ceros adelante y con la K en mayúscula. */
function rutNormalizado(rut: string): string {
  return rut.replace(/[.\s]/g, '').toUpperCase().replace(/^0+/, '');
}
