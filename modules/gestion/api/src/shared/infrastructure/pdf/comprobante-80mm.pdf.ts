import PDFDocument from 'pdfkit';
import { momentoChileno } from '@shared/domain/dia-chileno';
import { piezasDelPapel, type PiezasDelPapel } from '@shared/domain/papel-tributario';
import { renderizarQr } from './qr.renderer';
import { renderizarTimbrePdf417 } from './timbre-pdf417.renderer';

/**
 * Genera el PDF del comprobante en papel de 80 mm, el mismo formato que sale
 * por la impresora térmica del mostrador.
 *
 * POR QUÉ EXISTE, y por qué no alcanza con el PDF de SimpleAPI: el comprobante
 * INTERNO (`tipoDocumento = 'ticket'`, el negocio que emite sus documentos
 * tributarios en otro sistema) **no genera ningún DTE**, así que el proveedor
 * nunca va a poder producir su PDF. Además `obtenerPdf` del adapter simulado
 * directamente lanza, o sea que hoy no hay forma de bajar un PDF de nada
 * mientras no esté conectado el SII.
 *
 * POR QUÉ pdfkit y no un motor de HTML: lo que hay que dibujar es una columna
 * angosta de renglones con montos alineados a la derecha. Con pdfkit son cien
 * líneas legibles, sin Chromium en el contenedor ni dependencias nativas, y la
 * salida es determinística — un test puede afirmar el contenido renglón por
 * renglón. Un motor de navegador se justifica el día que haya que maquetar el
 * documento fiscal en formato carta.
 *
 * QUÉ DOCUMENTO DICE SER ESTE PAPEL no se decide acá: lo decide
 * `piezasDelPapel`, en el dominio, que es la misma regla que aplica el ticket
 * que sale del navegador. Con folio del SII este papel ES la representación
 * impresa del documento y lleva la leyenda de consulta; sin folio (comprobante
 * interno, o boleta que todavía no llegó al SII) es de cortesía y lo dice. El
 * timbre TED se dibuja cuando existe, pero imprimirlo es opcional desde el 1 de
 * enero de 2026 (Res. Ex. SII N° 207, de 2025): lo que hace al papel es el
 * folio.
 */

/** Ancho del papel de 80 mm en puntos PDF (1 pt = 1/72"). 80 mm ≈ 226,77 pt. */
const ANCHO_80MM = 226.77;
const MARGEN = 8;
const ANCHO_UTIL = ANCHO_80MM - MARGEN * 2;

/**
 * Lado del QR en puntos. 85 pt ≈ 3 cm en el papel: entra holgado en los 80 mm
 * y un teléfono lo enfoca sin tener que acercarse ni estirar el ticket.
 */
const LADO_QR = 85;

/**
 * El timbre PDF417 es ancho y bajo: nueve columnas de módulos entran en los
 * 80 mm sin achicarlos hasta lo ilegible, que es para lo que está calibrado
 * `renderizarTimbrePdf417`.
 */
const ANCHO_TIMBRE = ANCHO_UTIL;
const ALTO_TIMBRE = 55;

export interface LineaComprobantePdf {
  descripcion: string;
  cantidad: number;
  /** 'un', 'kg'… Se imprime cuando no es por unidad, para que se lea "0,755 kg". */
  unidad?: string | null;
  /** Precio unitario final, IVA incluido (el de góndola). */
  precioUnitario: number;
  /**
   * Rebaja de la línea en pesos, IVA incluido. Se imprime cuando la hay, igual
   * que en el ticket del mostrador: sin ella "2 x $1.000" y un total de $1.500
   * no cuadran a la vista.
   */
  descuento?: number;
  total: number;
}

export interface EmisorComprobantePdf {
  razonSocial: string;
  rut: string;
  giro: string | null;
  direccion: string | null;
  comuna: string | null;
}

/**
 * A QUIÉN SE LE FACTURA. Va solo en la factura y sus notas: el SII pide en el
 * papel la razón social, el RUT, el giro y la dirección del receptor. La
 * boleta no lo lleva.
 */
export interface ReceptorComprobantePdf {
  rut: string;
  razonSocial: string | null;
  giro: string | null;
  direccion: string | null;
  comuna: string | null;
}

export interface DatosComprobantePdf {
  /** Nombre comercial del negocio. */
  negocio: string;
  /**
   * Datos del local, cargados en Configuración. Aparte del emisor fiscal: los
   * necesita cualquier comercio, emita o no al SII, y sin ellos el cliente que
   * quiere cambiar algo no sabe a qué local volver ni a qué número llamar.
   */
  direccionNegocio?: string | null;
  telefonoNegocio?: string | null;
  /** Pie del ticket. Sin esto va "Gracias por tu compra". */
  mensajePie?: string | null;
  emisor: EmisorComprobantePdf | null;
  /** 'boleta' | 'factura' | 'ticket'. */
  tipoDocumento: string;
  /**
   * Código del SII del documento (39, 41, 33, 34), cuando la venta ya tiene uno.
   *
   * ES LO QUE PERMITE ESCRIBIR EL NOMBRE QUE EXIGE EL SII: sin él no se sabe si
   * la boleta es afecta o exenta, que son dos nombres distintos en el papel.
   */
  tipoDte?: number | null;
  /** Número interno del comprobante. */
  correlativo: number | null;
  /** Folio autorizado por el SII; null mientras no haya DTE. */
  folio: number | null;
  fecha: Date;
  lineas: LineaComprobantePdf[];
  neto: number;
  exento: number;
  /**
   * La garantía de los envases retornables, en la factura y sus notas: va
   * aparte del exento, como en el documento (`GrntDep`). Ausente en lo demás.
   */
  garantiaEnvases?: number;
  iva: number;
  total: number;
  medioPago?: string | null;
  /**
   * EL TIMBRE ELECTRÓNICO DEL SII, tal como quedó en el XML firmado.
   *
   * El formato del SII lo pide como sección propia del documento impreso,
   * "firma electrónica sobre la información representativa del documento para
   * permitir la validación del documento impreso". IMPRIMIRLO ES OPCIONAL desde
   * el 1 de enero de 2026 (Res. Ex. SII N° 207, de 2025): lo que hace al papel
   * la representación impresa es el folio, así que sin timbre el papel sigue
   * siendo el documento y no vuelve a ser de cortesía.
   *
   * Se pasa el `<TED>` crudo y se dibuja como PDF417. No se regenera acá: el
   * timbre es el que se firmó al emitir, y rehacerlo daría uno distinto que no
   * valida contra el documento.
   *
   * `null` en el comprobante interno y mientras la venta no tenga DTE.
   */
  timbreTed?: string | null;
  /**
   * A dónde puede ir el comprador a ver su documento en el SII, impreso como QR.
   *
   * ES EL ÚNICO PUENTE ENTRE EL PAPEL Y LA CONSULTA PÚBLICA. La página existe y
   * se entra con el identificador del documento, que nadie puede adivinar: el
   * enlace es la llave. Sin imprimirlo acá, la llave no se entrega nunca y el
   * comprador se va con un papel que no dice cómo verificar su boleta.
   *
   * `null` cuando la venta todavía no tiene documento con folio, que es el caso
   * del comprobante interno y el de una boleta que aún no llegó al SII: un QR
   * que lleva a una página vacía es peor que no ponerlo.
   */
  urlConsulta?: string | null;
  /** El cliente de la factura. Ausente en la boleta y el comprobante interno. */
  receptor?: ReceptorComprobantePdf | null;
  /**
   * A qué documento se refiere este (la factura que corrige una nota de
   * crédito), ya en palabras: "Factura electrónica N° 120 del 18/10/2026".
   */
  referencias?: string[];
  /**
   * LA COPIA CEDIBLE de la factura: la que el comerciante se queda para
   * cederla (factoring). Lleva el recuadro del acuse de recibo que firma quien
   * recibe la mercadería y la palabra CEDIBLE. Solo en factura (33 y 34).
   */
  cedible?: boolean;
}

/** La leyenda del acuse de recibo, como la fija la Ley 19.983. */
export const LEYENDA_ACUSE_DE_RECIBO =
  'El acuse de recibo que se declara en este acto, de acuerdo a lo dispuesto en la letra b) del ' +
  'Art. 4°, y la letra c) del Art. 5° de la Ley 19.983, acredita que la entrega de mercaderías o ' +
  'servicio(s) prestado(s) ha(n) sido recibido(s).';

const MEDIOS: Record<string, string> = {
  efectivo: 'Efectivo',
  debito: 'Débito',
  credito: 'Crédito',
  transferencia: 'Transferencia',
};

/** $1.234, con el punto de miles chileno. */
export function clp(pesos: number): string {
  return `$${Math.round(pesos).toLocaleString('es-CL')}`;
}

/**
 * El RUT como se escribe en Chile: 76.123.456-0. Se guarda sin puntos, que es
 * como lo pide el SII en el XML, pero en el papel se lee con puntos, igual que
 * en el carnet y en el ticket del mostrador.
 */
export function rutConPuntos(rut: string): string {
  const limpio = rut.replace(/[^0-9kK]/g, '').toUpperCase();
  if (limpio.length < 2) return rut;
  const cuerpo = limpio.slice(0, -1).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return `${cuerpo}-${limpio.slice(-1)}`;
}

/** 0,755 con coma decimal, y sin decimales cuando es entero. */
function cantidad(valor: number): string {
  return Number.isInteger(valor) ? String(valor) : valor.toFixed(3).replace('.', ',');
}

/**
 * La fecha y la hora en Chile, no las del servidor. Producción corre en UTC:
 * una boleta de las 22:30 del 01-12 salía impresa "02/12/2026 01:30", con un
 * día distinto del que dice su timbre.
 */
function fechaHora(fecha: Date): string {
  const [dia, hora] = momentoChileno(fecha).split('T');
  const [aaaa, mm, dd] = dia.split('-');
  return `${dd}/${mm}/${aaaa} ${hora.slice(0, 5)}`;
}

/**
 * El timbre, o `null` si no se pudo generar.
 *
 * Mismo criterio que el QR: un ticket sin timbre es un problema, un ticket que
 * no sale es un cliente esperando en la caja. Y desde 2026 imprimirlo es
 * opcional, así que el papel sale completo igual: la leyenda de consulta va, y
 * el descargo no se convierte en "comprobante de cortesía" por eso.
 */
async function pintarTimbre(ted: string): Promise<Buffer | null> {
  try {
    return await renderizarTimbrePdf417(ted);
  } catch {
    return null;
  }
}

/**
 * El QR, o `null` si no se pudo generar.
 *
 * Un ticket sin QR es un inconveniente; un ticket que no sale es un cliente
 * esperando en la caja. Por eso esto no propaga el error.
 */
async function pintarQr(url: string): Promise<Buffer | null> {
  try {
    return await renderizarQr(url);
  } catch {
    return null;
  }
}

/**
 * Cómo se llama el documento y qué le corresponde llevar al papel.
 *
 * `hayTimbre` no es `datos.timbreTed`: el timbre puede venir en los datos y no
 * llegar a dibujarse si el generador del símbolo falla.
 */
function piezasDe(datos: DatosComprobantePdf, hayTimbre: boolean): PiezasDelPapel {
  return piezasDelPapel({
    tipoDocumento: datos.tipoDocumento,
    tipoDte: datos.tipoDte,
    folio: datos.folio,
    correlativo: datos.correlativo,
    hayTimbre,
  });
}

/** Alto en puntos según lo que se va a imprimir, contando renglones. */
function altoEstimado(datos: DatosComprobantePdf): number {
  const ALTO_RENGLON = 11.5;
  let renglones = 1; // el nombre del negocio
  if (datos.direccionNegocio) renglones += 1;
  if (datos.telefonoNegocio) renglones += 1;
  if (datos.emisor) {
    renglones += 1; // RUT
    if (datos.emisor.razonSocial !== datos.negocio) renglones += 1;
    if (datos.emisor.giro) renglones += 1;
    if (datos.emisor.direccion || datos.emisor.comuna) renglones += 1;
  }
  renglones += 2; // título del documento y fecha
  if (datos.receptor) renglones += 5; // título, razón social, RUT, giro y dirección
  renglones += (datos.referencias ?? []).length * 2;
  if (datos.cedible) renglones += 16; // el recuadro del acuse, su leyenda y CEDIBLE
  if (datos.tipoDocumento !== 'ticket' && datos.folio == null) renglones += 1;
  renglones += datos.lineas.length * 2; // descripción y cantidad por precio
  renglones += datos.lineas.filter((l) => (l.descuento ?? 0) > 0).length; // la rebaja
  renglones += [datos.exento > 0, datos.neto > 0, datos.iva > 0, (datos.garantiaEnvases ?? 0) > 0].filter(Boolean).length;
  renglones += datos.medioPago ? 2 : 1; // total y medio de pago
  renglones += 3; // descargo y agradecimiento
  // El QR con su título y la dirección escrita abajo, por si no escanea.
  const alturaQr = datos.urlConsulta ? LADO_QR + ALTO_RENGLON * 2 + 8 : 0;
  // El timbre con su título y la leyenda del SII debajo.
  const alturaTimbre = datos.timbreTed ? ALTO_TIMBRE + ALTO_RENGLON * 2 + 8 : 0;
  // Cuatro separadores con su aire, más los márgenes.
  return Math.ceil(renglones * ALTO_RENGLON + alturaQr + alturaTimbre + 4 * 10 + MARGEN * 2);
}

export async function generarComprobante80mm(datos: DatosComprobantePdf): Promise<Buffer> {
  // El QR se dibuja igual que una imagen, y dibujar es síncrono: se pinta
  // ANTES de abrir el documento para no tener que await en medio del armado.
  // Si el generador del símbolo falla, el ticket sale sin QR en vez de no
  // salir: el papel que el cliente está esperando vale más que el enlace.
  const qr = datos.urlConsulta ? await pintarQr(datos.urlConsulta) : null;
  const timbre = datos.timbreTed ? await pintarTimbre(datos.timbreTed) : null;

  const doc = new PDFDocument({
    // El alto se calcula según el contenido en vez de dejar un margen holgado:
    // el papel térmico es continuo y cada punto que sobra es papel que la
    // impresora corta en blanco. Se estima por renglones (~11 pt cada uno) con
    // un colchón chico para el que se parta en dos líneas.
    size: [ANCHO_80MM, altoEstimado(datos)],
    margins: { top: MARGEN, bottom: MARGEN, left: MARGEN, right: MARGEN },
  });

  const trozos: Buffer[] = [];
  const listo = new Promise<Buffer>((resolve, reject) => {
    doc.on('data', (t: Buffer) => trozos.push(t));
    doc.on('end', () => resolve(Buffer.concat(trozos)));
    doc.on('error', reject);
  });

  const centrado = (texto: string, opciones: { negrita?: boolean; tamano?: number } = {}) => {
    doc
      .font(opciones.negrita ? 'Helvetica-Bold' : 'Helvetica')
      .fontSize(opciones.tamano ?? 8)
      .text(texto, MARGEN, doc.y, { width: ANCHO_UTIL, align: 'center' });
  };

  /** Etiqueta a la izquierda y monto a la derecha, en el mismo renglón. */
  const fila = (izq: string, der: string, negrita = false) => {
    const y = doc.y;
    doc.font(negrita ? 'Helvetica-Bold' : 'Helvetica').fontSize(negrita ? 9 : 8);
    doc.text(izq, MARGEN, y, { width: ANCHO_UTIL * 0.6, align: 'left' });
    doc.text(der, MARGEN + ANCHO_UTIL * 0.6, y, { width: ANCHO_UTIL * 0.4, align: 'right' });
  };

  const separador = () => {
    doc.moveDown(0.3);
    doc
      .moveTo(MARGEN, doc.y)
      .lineTo(MARGEN + ANCHO_UTIL, doc.y)
      .dash(1, { space: 1 })
      .stroke()
      .undash();
    doc.moveDown(0.3);
  };

  // ---- Cabecera: quién vende ----
  centrado(datos.negocio, { negrita: true, tamano: 10 });
  if (datos.direccionNegocio) centrado(datos.direccionNegocio);
  if (datos.telefonoNegocio) centrado(`Tel ${datos.telefonoNegocio}`);
  if (datos.emisor) {
    // Cuando el nombre comercial y la razón social son el mismo texto, se
    // imprime una sola vez: repetirlo hace ver el papel como un error.
    if (datos.emisor.razonSocial !== datos.negocio) centrado(datos.emisor.razonSocial);
    centrado(`RUT ${rutConPuntos(datos.emisor.rut)}`);
    if (datos.emisor.giro) centrado(datos.emisor.giro);
    const domicilio = [datos.emisor.direccion, datos.emisor.comuna].filter(Boolean).join(', ');
    if (domicilio) centrado(domicilio);
  }

  separador();

  // ---- Qué documento es. La regla es la misma que aplica el ticket que sale
  // del navegador, y vive en `piezasDelPapel`: el nombre del documento va en
  // palabras, como lo pide el SII, y el número que se muestra es el FOLIO,
  // nunca el correlativo interno disfrazado de folio.
  const piezas = piezasDe(datos, timbre !== null);
  centrado(piezas.numero != null ? `${piezas.titulo} ${piezas.numero}` : piezas.titulo, {
    negrita: true,
    tamano: 9,
  });
  if (piezas.folioPendiente && datos.correlativo != null) {
    centrado(`Folio del SII pendiente · referencia interna N° ${datos.correlativo}`);
  }
  centrado(fechaHora(datos.fecha));

  // ---- A quién se le factura. Lo pide el SII en el papel de la factura.
  if (datos.receptor) {
    separador();
    const r = datos.receptor;
    doc.font('Helvetica-Bold').fontSize(8).text('Cliente', MARGEN, doc.y, { width: ANCHO_UTIL });
    const renglon = (texto: string) =>
      doc.font('Helvetica').fontSize(8).text(texto, MARGEN, doc.y, { width: ANCHO_UTIL });
    if (r.razonSocial) renglon(r.razonSocial);
    renglon(`RUT ${rutConPuntos(r.rut)}`);
    if (r.giro) renglon(`Giro: ${r.giro}`);
    const domicilio = [r.direccion, r.comuna].filter(Boolean).join(', ');
    if (domicilio) renglon(domicilio);
  }
  for (const referencia of datos.referencias ?? []) {
    doc.font('Helvetica').fontSize(8).text(`Referencia: ${referencia}`, MARGEN, doc.y, { width: ANCHO_UTIL });
  }

  separador();

  // ---- El detalle ----
  for (const linea of datos.lineas) {
    doc.font('Helvetica').fontSize(8).text(linea.descripcion, MARGEN, doc.y, { width: ANCHO_UTIL });
    const unidad = linea.unidad && linea.unidad.toLowerCase() !== 'un' ? ` ${linea.unidad}` : '';
    fila(`  ${cantidad(linea.cantidad)}${unidad} x ${clp(linea.precioUnitario)}`, clp(linea.total));
    if ((linea.descuento ?? 0) > 0) fila('  Descuento', `-${clp(linea.descuento ?? 0)}`);
  }

  separador();

  // ---- Los totales ----
  if (datos.exento > 0) fila('Exento', clp(datos.exento));
  if ((datos.garantiaEnvases ?? 0) > 0) fila('Garantía envases', clp(datos.garantiaEnvases ?? 0));
  if (datos.neto > 0) fila('Neto', clp(datos.neto));
  if (datos.iva > 0) fila('IVA 19%', clp(datos.iva));
  fila('TOTAL', clp(datos.total), true);
  if (datos.medioPago) {
    fila('Pagado con', MEDIOS[datos.medioPago] ?? datos.medioPago);
  }

  separador();

  // ---- El descargo. Es el único lugar del papel donde el cliente puede
  // enterarse de qué tiene en la mano, y acá no se miente.
  //
  // CON FOLIO ESTE PAPEL ES EL DOCUMENTO: decir "comprobante de cortesía"
  // mandaría al comprador a buscar otro documento que no existe. Sin folio
  // todavía no es su boleta, y ahí sí lo dice.
  if (piezas.esRepresentacionImpresa) {
    if (piezas.conTimbre && timbre !== null) {
      centrado('Timbre Electrónico SII', { negrita: true });
      doc.image(timbre, MARGEN + (ANCHO_UTIL - ANCHO_TIMBRE) / 2, doc.y + 3, {
        width: ANCHO_TIMBRE,
        height: ALTO_TIMBRE,
      });
      doc.y += ALTO_TIMBRE + 6;
    }
    // LA LEYENDA VA DEBAJO DEL TIMBRE cuando lo hay, y esa posición la pide el
    // formato del SII: "el sitio web donde estará disponible la consulta deberá
    // estar señalado en la representación impresa como una leyenda bajo el
    // timbre electrónico". Sin timbre va igual: es lo que le dice al comprador
    // dónde verificar su boleta. Cuándo corresponde lo decide `piezasDelPapel`,
    // que es la misma regla del ticket del navegador.
    if (piezas.conLeyendaSii) centrado('Verifique en www.sii.cl', { tamano: 7 });
  } else if (piezas.folioPendiente) {
    centrado('Comprobante de cortesía.');
    centrado('El documento tributario es el que emite el SII.');
  } else {
    centrado('COMPROBANTE INTERNO', { negrita: true });
    centrado('No válido como boleta ni factura.');
  }

  // ---- El QR de la consulta pública. Va después del descargo a propósito:
  // el descargo dice que este papel no es el documento, y el QR dice dónde
  // está el que sí lo es.
  if (qr !== null && datos.urlConsulta) {
    doc.moveDown(0.5);
    centrado('Revisa tu documento en el SII', { negrita: true });
    doc.image(qr, MARGEN + (ANCHO_UTIL - LADO_QR) / 2, doc.y + 3, {
      width: LADO_QR,
      height: LADO_QR,
    });
    doc.y += LADO_QR + 6;
    // La dirección también escrita: el papel se arruga y hay teléfonos que no
    // leen un QR desvaído, pero cualquiera puede teclear una línea.
    centrado(datos.urlConsulta, { tamano: 6 });
  }

  // ---- La copia cedible: el recuadro del acuse de recibo, que firma quien
  // recibe la mercadería, y la palabra CEDIBLE. Sin esto la factura no se
  // puede ceder (Ley 19.983).
  if (datos.cedible) {
    separador();
    doc.font('Helvetica-Bold').fontSize(8).text('ACUSE DE RECIBO', MARGEN, doc.y, { width: ANCHO_UTIL });
    for (const campo of ['Nombre', 'RUT', 'Fecha', 'Recinto', 'Firma']) {
      doc.moveDown(0.4);
      fila(`${campo}:`, '______________________');
    }
    doc.moveDown(0.4);
    doc.font('Helvetica').fontSize(6).text(LEYENDA_ACUSE_DE_RECIBO, MARGEN, doc.y, { width: ANCHO_UTIL });
    doc.moveDown(0.4);
    centrado('CEDIBLE', { negrita: true, tamano: 12 });
  }

  doc.moveDown(0.5);
  centrado(datos.mensajePie || 'Gracias por tu compra');

  doc.end();
  return listo;
}
