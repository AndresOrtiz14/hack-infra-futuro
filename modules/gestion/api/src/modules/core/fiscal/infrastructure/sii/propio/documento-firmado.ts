import { DatosDteOrigen } from '../../../domain/datos-dte-origen';
import { CafDeOtroRutAlTimbrarException } from '../../../fiscal.exceptions';
import { TipoDte } from '../../../domain/value-objects/tipo-dte.vo';
import { extraerLlavesDelCaf } from './caf-llave.parser';
import { construirDocumento, envolverEnDte } from './dte-xml.builder';
import { construirTimbre } from './ted.builder';
import { firmarDocumento, type CredencialesDeFirma } from './xmldsig.firmador';

/**
 * EL DOCUMENTO COMPLETO, DE PRINCIPIO A FIN.
 *
 * Las cinco piezas de esta carpeta hacen cada una su parte; esto es el orden en
 * que se llaman. Es el equivalente exacto de lo que hoy cuesta una llamada a
 * SimpleAPI por cada boleta, que es el 96 por ciento del consumo del plan.
 *
 * EL ORDEN NO ES LIBRE y cada paso depende del anterior:
 *
 *   1. del CAF sale la llave con la que se firma el timbre. Es una llave del
 *      SII, distinta del certificado del negocio,
 *   2. el timbre se arma y se firma con esa llave,
 *   3. el documento se arma CON el timbre adentro,
 *   4. el documento entero se firma con el certificado del negocio,
 *   5. las dos cosas se envuelven en el `<DTE>`.
 *
 * Invertir 3 y 4 es el error clásico: firmar el documento antes de meterle el
 * timbre da una firma que no cubre el timbre, y el SII rechaza.
 */

export interface DocumentoPorEmitir {
  datos: DatosDteOrigen;
  tipoDte: TipoDte;
  /** El folio ya asignado. Sale del CAF y no se inventa acá. */
  folio: number;
  /** El XML del CAF tal como lo entregó el SII, con la llave adentro. */
  cafXml: string;
  /** La llave y el certificado del negocio, sacados de su `.pfx`. */
  credenciales: CredencialesDeFirma;
  /**
   * El momento que va en el timbre y en la firma.
   *
   * ES UN PARÁMETRO A PROPÓSITO, no un `new Date()` acá adentro. Si un envío
   * falla y se reintenta, el documento tiene que salir IDÉNTICO al anterior: si
   * cambia aunque sea el segundo, cambia la firma, y para el SII pasa a ser
   * otro documento con el mismo folio. Quien reintenta guarda este momento y lo
   * vuelve a pasar.
   */
  momento: Date;
}

export function construirDocumentoFirmado(partes: DocumentoPorEmitir): string {
  const { datos, tipoDte, folio, momento, credenciales } = partes;
  const llavesDelCaf = extraerLlavesDelCaf(partes.cafXml);
  exigirQueLosFoliosSeanDelEmisor(llavesDelCaf.nodoCafXml, datos.emisor.rut);

  const timbre = construirTimbre({
    rutEmisor: datos.emisor.rut,
    tipoDte: tipoDte.codigo,
    folio,
    fechaEmision: datos.fechaEmision,
    rutReceptor: datos.receptor.rut,
    // En una boleta a consumidor final no hay nombre, y el timbre igual lleva
    // el campo. Va vacío, no ausente. FUERA DE LA BOLETA NO PUEDE IR VACÍO: en
    // `DTE_v10.xsd` el `RSR` tiene largo mínimo 1, y una nota de crédito a
    // consumidor final (la que anula una boleta) salía rechazada por esquema.
    // Va el mismo nombre que el documento pone en `RznSocRecep`.
    razonSocialReceptor: datos.receptor.razonSocial ?? (tipoDte.esBoleta() ? '' : 'Consumidor Final'),
    montoTotal: datos.totales.total,
    // El timbre lleva solo el PRIMER item, recortado. Es para que quepa en el
    // código de barras impreso, no un resumen de la venta.
    primerItem: datos.detalles[0]?.nombre ?? '',
    nodoCafXml: llavesDelCaf.nodoCafXml,
    llavePrivadaPem: llavesDelCaf.privadaPem,
    momento,
  });

  const id = identificador(tipoDte, folio);
  const documento = construirDocumento({
    datos,
    tipoDte,
    folio,
    timbre,
    id,
    momentoDeFirma: momento,
  });

  return envolverEnDte(documento, firmarDocumento(documento, id, credenciales));
}

/**
 * EL CAF TIENE QUE SER DEL MISMO RUT QUE EMITE (F2.5 del 01-12).
 *
 * El timbre lleva el RUT del emisor (`RE`) y, pegado, el CAF que el SII firmó
 * para un RUT. Si no calzan, el SII rechaza el documento y el folio se quema.
 * La carga ya lo revisa, pero quedan los lotes cargados antes de eso y el
 * negocio al que después le cambian el RUT. Se compara sin puntos ni espacios,
 * sin ceros adelante y con la K en mayúscula, como al cargar. Un CAF sin `RE`
 * no se frena acá: no es lo que se busca y lo revisa el SII.
 */
function exigirQueLosFoliosSeanDelEmisor(nodoCafXml: string, rutEmisor: string): void {
  const rutDelCaf = /<RE>([^<]+)<\/RE>/.exec(nodoCafXml)?.[1]?.trim();
  if (rutDelCaf === undefined || rutDelCaf === '') return;
  if (paraComparar(rutDelCaf) !== paraComparar(rutEmisor)) {
    throw new CafDeOtroRutAlTimbrarException(rutDelCaf, rutEmisor);
  }
}

function paraComparar(rut: string): string {
  return rut.replace(/[.\s]/g, '').toUpperCase().replace(/^0+/, '');
}

/**
 * El nombre interno con que la firma referencia al documento.
 *
 * El SII no pide una forma concreta: lo único que exige es que el `ID` del
 * `<Documento>` y el `URI` de la referencia calcen. Se elige uno DETERMINISTA,
 * derivado del tipo y el folio, por la misma razón que el momento es parámetro:
 * dos veces el mismo documento tienen que dar el mismo texto. El proveedor usa
 * una marca de tiempo, que cambia en cada intento.
 */
function identificador(tipoDte: TipoDte, folio: number): string {
  return `T_${tipoDte.codigo}_${folio}`;
}
