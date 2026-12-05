import { XmlDeFacturaIlegibleException } from '../../compras.exceptions';

/**
 * LA FACTURA DEL PROVEEDOR, TAL COMO VIENE EN SU XML.
 *
 * Todo proveedor que emite factura electrónica está obligado a mandarle al
 * comprador el XML del documento. Ese archivo trae lo mismo que el papel, pero
 * ordenado: quién la emitió, el folio, cada renglón con su código, cantidad y
 * precio, los descuentos y los impuestos. Leerlo es exacto; tipearlo es donde
 * se equivoca la gente.
 *
 * ACÁ SOLO SE LEE, NO SE INTERPRETA. Qué renglón es mercadería, cuánto cuesta
 * cada uno y qué impuesto es costo lo decide `cuadrarDocumento`. Separado así,
 * cada mitad se prueba sola, y un formato raro de un proveedor se arregla en un
 * solo lugar.
 *
 * POR QUÉ A MANO Y NO CON UN PARSER: es lo mismo que hace el lector del
 * intercambio en fiscal, y por la misma razón. El formato lo fija el SII y es
 * rígido; un parser agregaría una dependencia que procesa entrada ajena para
 * sacar una treintena de campos. Lo que sí hay que hacer a mano, y se hace:
 * decodificar las entidades (`&amp;`), aceptar un prefijo de espacio de nombres
 * (`<sii:Folio>`), saltarse los comentarios y sacar el timbre y la firma antes
 * de buscar, porque adentro repiten nombres de etiquetas.
 *
 * Y LEER EN UNA SOLA PASADA. La primera versión buscaba cada bloque con una
 * expresión perezosa (`<Detalle>[\s\S]*?</Detalle>`), que con una etiqueta sin
 * cerrar recorre el archivo entero una vez por cada apertura. Un archivo de
 * 1,4 MB armado así tenía al servidor 90 segundos ocupado, para todos los
 * negocios. Ahora, si una apertura no tiene cierre, ninguna de las que siguen
 * lo tendrá, y se deja de buscar: el tiempo crece parejo con el tamaño.
 *
 * LO QUE NO HACE: no verifica la firma ni el timbre. Para el archivo que sube
 * el propio comerciante no hace falta; para el que llegue solo por correo sí, y
 * eso va con la casilla.
 */

export interface CodigoDelRenglon {
  /** `TpoCodigo`: EAN13, DUN14, INT1, PLU... Cada proveedor usa el suyo. */
  tipo: string;
  valor: string;
}

export interface RenglonDelDocumento {
  /** `NroLinDet`: la posición del renglón en la factura. */
  numero: number;
  codigos: CodigoDelRenglon[];
  /**
   * `IndExe`: null es afecto a IVA; 1 exento; 2 no facturable; 3 garantía de
   * envases; 4 y 5 son de guía; 6 no facturable negativo.
   */
  indicadorExencion: number | null;
  nombre: string;
  descripcion: string | null;
  /** `QtyItem`. Opcional en el formato: los servicios no siempre la traen. */
  cantidad: number | null;
  unidad: string | null;
  /** `PrcItem`. Puede traer decimales. */
  precioUnitario: number | null;
  /** `CodImpAdic`: el impuesto adicional que lleva este renglón, si lleva. */
  codigoImpuestoAdicional: string | null;
  /** `MontoItem`: cantidad por precio, ya con el descuento y el recargo del renglón. */
  monto: number;
}

export interface ImpuestoDelDocumento {
  /** `TipoImp`: 24 licores, 25 vinos, 26 cervezas, 27 bebidas, 271 azucaradas... */
  tipo: string;
  tasa: number | null;
  monto: number;
}

export interface DescuentoGlobal {
  /** D descuento, R recargo. */
  movimiento: 'D' | 'R';
  /** '%' o '$'. */
  tipoValor: string;
  valor: number;
  /** `IndExeDR`: null afecta a lo afecto; 1 a lo exento; 2 a lo no facturable. */
  indicadorExencion: number | null;
}

export interface ReferenciaDelDocumento {
  /** `TpoDocRef`: 52 guía de despacho, 801 orden de compra, 33 factura... */
  tipoDocumento: string;
  folio: string | null;
  /** `CodRef` en las notas: 1 anula, 2 corrige texto, 3 corrige montos. */
  codigo: number | null;
  razon: string | null;
}

export interface DocumentoDelProveedor {
  tipoDte: number;
  folio: number;
  /** 'AAAA-MM-DD', tal como viene. */
  fechaEmision: string;
  /** 'AAAA-MM-DD' o null. Cuándo hay que pagarla. */
  fechaVencimiento: string | null;
  /**
   * `MntBruto=1`: los precios y montos de los renglones vienen CON IVA. Pasa
   * poco, pero leerlos como netos inflaría el costo un 19%.
   */
  montosBrutos: boolean;
  emisor: {
    rut: string;
    razonSocial: string;
    giro: string | null;
    direccion: string | null;
    comuna: string | null;
  };
  receptor: {
    rut: string;
    razonSocial: string | null;
  };
  totales: {
    neto: number | null;
    exento: number | null;
    iva: number | null;
    impuestos: ImpuestoDelDocumento[];
    total: number;
    /** `MontoNF`: lo no facturable, como la garantía de los envases. */
    noFacturable: number | null;
  };
  renglones: RenglonDelDocumento[];
  descuentosGlobales: DescuentoGlobal[];
  referencias: ReferenciaDelDocumento[];
}

/**
 * Los documentos que trae el archivo. Un envío puede traer varios (el
 * proveedor manda las facturas del día juntas), y también sirve el DTE suelto
 * que algunos sistemas adjuntan sin sobre.
 */
export function leerDocumentosDelProveedor(xml: string): DocumentoDelProveedor[] {
  const limpio = sinBloques(sinComentarios(sinNulos(xml)), ['TED', 'Signature']);
  const bloques = todos(limpio, 'Documento');

  if (bloques.length === 0) {
    if (/<(?:\w+:)?(RespuestaDTE|EnvioRecibos)\b/.test(xml)) {
      throw new XmlDeFacturaIlegibleException(
        'ese archivo es la respuesta o el acuse de un documento, no la factura',
      );
    }
    throw new XmlDeFacturaIlegibleException('no trae ninguna factura adentro');
  }

  return bloques.map(leerDocumento);
}

export interface DocumentoConSuXml {
  documento: DocumentoDelProveedor;
  /**
   * El XML de ESE documento solo: la declaración y su `<DTE>` entero, con el
   * timbre y la firma, tal como vino. Un envío trae varios documentos, y
   * guardar el envío entero por cada uno multiplicaba el archivo: un correo de
   * 1 MB con 3.000 documentos dejaba 3 GB escritos.
   */
  xml: string;
}

/**
 * Cada documento del archivo con su propio XML. Los que no se pueden leer se
 * cuentan aparte en vez de tumbar a los demás del mismo envío.
 */
export function separarDocumentos(xml: string): { documentos: DocumentoConSuXml[]; ilegibles: number } {
  const original = sinComentarios(sinNulos(xml));
  const declaracion =
    /^\s*<\?xml[^>]*\?>/.exec(original)?.[0].trim() ?? '<?xml version="1.0" encoding="ISO-8859-1"?>';
  const bloques = [...recorrer(original, 'DTE')];

  if (bloques.length === 0) {
    return { documentos: leerDocumentosDelProveedor(original).map((documento) => ({ documento, xml: original })), ilegibles: 0 };
  }

  const documentos: DocumentoConSuXml[] = [];
  let ilegibles = 0;
  for (const bloque of bloques) {
    const fragmento = `${declaracion}\n${original.slice(bloque.inicio, bloque.fin)}`;
    try {
      for (const documento of leerDocumentosDelProveedor(fragmento)) documentos.push({ documento, xml: fragmento });
    } catch (error) {
      if (!(error instanceof XmlDeFacturaIlegibleException)) throw error;
      ilegibles += 1;
    }
  }
  return { documentos, ilegibles };
}

/** El elemento entero, con sus etiquetas, tal como está escrito. Lo usa el timbre. */
export function elementoCrudo(xml: string, etiqueta: string): string | undefined {
  for (const bloque of recorrer(xml, etiqueta)) return xml.slice(bloque.inicio, bloque.fin);
  return undefined;
}

/** El texto de una etiqueta simple, decodificado. */
export function textoDe(xml: string, etiqueta: string): string | undefined {
  return valor(xml, etiqueta);
}

function leerDocumento(bloque: string): DocumentoDelProveedor {
  const encabezado = primero(bloque, 'Encabezado') ?? '';
  const idDoc = primero(encabezado, 'IdDoc') ?? '';
  const emisor = primero(encabezado, 'Emisor') ?? '';
  const receptor = primero(encabezado, 'Receptor') ?? '';
  const totales = primero(encabezado, 'Totales') ?? '';

  const tipoDte = entero(valor(idDoc, 'TipoDTE'));
  const folio = entero(valor(idDoc, 'Folio'));
  const rutEmisor = valor(emisor, 'RUTEmisor');
  const total = entero(valor(totales, 'MntTotal'));
  if (tipoDte === null || folio === null || rutEmisor === undefined || total === null) {
    throw new XmlDeFacturaIlegibleException(
      'le falta el tipo, el folio, el RUT del emisor o el total',
    );
  }
  // Sin una fecha que se pueda leer, la compra quedaría con la de hoy sin que
  // nadie lo note, y el libro de compras la pondría en el mes equivocado. Y una
  // fecha que no existe (30 de febrero) reventaba recién en la base.
  const fechaEmision = valor(idDoc, 'FchEmis') ?? '';
  if (!esFechaReal(fechaEmision)) {
    throw new XmlDeFacturaIlegibleException(`la fecha de emisión de la factura ${folio} no se puede leer`);
  }
  // Un monto que no cabe en un entero de la base no es una factura de un
  // almacén: es un archivo roto o armado, y reventaba con error del sistema.
  if (Math.abs(total) > MONTO_MAXIMO || Math.abs(folio) > MONTO_MAXIMO || tipoDte > 999) {
    throw new XmlDeFacturaIlegibleException(`la factura ${folio} trae un monto o un número imposible`);
  }

  const renglones = todos(bloque, 'Detalle').map(leerRenglon);
  if (renglones.some((r) => Math.abs(r.monto) > MONTO_MAXIMO || Math.abs(r.cantidad ?? 0) > MONTO_MAXIMO)) {
    throw new XmlDeFacturaIlegibleException(`la factura ${folio} trae un renglón con un monto imposible`);
  }

  return {
    tipoDte,
    folio,
    fechaEmision,
    fechaVencimiento: valor(idDoc, 'FchVenc') ?? null,
    montosBrutos: valor(idDoc, 'MntBruto') === '1',
    emisor: {
      rut: rutEmisor,
      razonSocial: valor(emisor, 'RznSoc') ?? valor(emisor, 'RznSocEmisor') ?? '',
      giro: valor(emisor, 'GiroEmis') ?? valor(emisor, 'GiroEmisor') ?? null,
      direccion: valor(emisor, 'DirOrigen') ?? null,
      comuna: valor(emisor, 'CmnaOrigen') ?? null,
    },
    receptor: {
      rut: valor(receptor, 'RUTRecep') ?? '',
      razonSocial: valor(receptor, 'RznSocRecep') ?? null,
    },
    totales: {
      neto: entero(valor(totales, 'MntNeto')),
      exento: entero(valor(totales, 'MntExe')),
      iva: entero(valor(totales, 'IVA')),
      impuestos: todos(totales, 'ImptoReten').map((imp) => ({
        tipo: valor(imp, 'TipoImp') ?? '',
        tasa: numero(valor(imp, 'TasaImp')),
        monto: entero(valor(imp, 'MontoImp')) ?? 0,
      })),
      total,
      noFacturable: entero(valor(totales, 'MontoNF')),
    },
    renglones,
    descuentosGlobales: todos(bloque, 'DscRcgGlobal').map((dr) => ({
      movimiento: valor(dr, 'TpoMov') === 'R' ? 'R' : 'D',
      tipoValor: valor(dr, 'TpoValor') ?? '$',
      valor: numero(valor(dr, 'ValorDR')) ?? 0,
      indicadorExencion: entero(valor(dr, 'IndExeDR')),
    })),
    referencias: todos(bloque, 'Referencia').map((ref) => ({
      tipoDocumento: valor(ref, 'TpoDocRef') ?? '',
      folio: valor(ref, 'FolioRef') ?? null,
      codigo: entero(valor(ref, 'CodRef')),
      razon: valor(ref, 'RazonRef') ?? null,
    })),
  };
}

function leerRenglon(detalle: string, posicion: number): RenglonDelDocumento {
  return {
    numero: entero(valor(detalle, 'NroLinDet')) ?? posicion + 1,
    codigos: todos(detalle, 'CdgItem')
      .map((cdg) => ({ tipo: valor(cdg, 'TpoCodigo') ?? '', valor: valor(cdg, 'VlrCodigo') ?? '' }))
      .filter((c) => c.valor !== ''),
    indicadorExencion: entero(valor(detalle, 'IndExe')),
    nombre: valor(detalle, 'NmbItem') ?? '',
    descripcion: valor(detalle, 'DscItem') ?? null,
    cantidad: numero(valor(detalle, 'QtyItem')),
    unidad: valor(detalle, 'UnmdItem') ?? null,
    precioUnitario: numero(valor(detalle, 'PrcItem')),
    codigoImpuestoAdicional: valor(detalle, 'CodImpAdic') ?? null,
    monto: entero(valor(detalle, 'MontoItem')) ?? 0,
  };
}

/**
 * Los comentarios fuera. Uno puesto antes del folio real (`<!-- <Folio>1</Folio>
 * -->`) hacía que se leyera el folio del comentario.
 */
function sinComentarios(xml: string): string {
  let resultado = '';
  let desde = 0;
  for (;;) {
    const inicio = xml.indexOf('<!--', desde);
    if (inicio === -1) return resultado + xml.slice(desde);
    resultado += xml.slice(desde, inicio);
    const fin = xml.indexOf('-->', inicio + 4);
    if (fin === -1) return resultado;
    desde = fin + 3;
  }
}

/**
 * El timbre trae su propia copia del RUT, el folio y el primer ítem, y la firma
 * trae bloques con nombres que no son nuestros. Sacarlos antes de buscar evita
 * leer el dato de adentro del timbre en vez del documento.
 */
function sinBloques(xml: string, etiquetas: string[]): string {
  let resultado = xml;
  for (const etiqueta of etiquetas) {
    let armado = '';
    let desde = 0;
    for (const bloque of recorrer(resultado, etiqueta)) {
      armado += resultado.slice(desde, bloque.inicio);
      desde = bloque.fin;
    }
    resultado = armado + resultado.slice(desde);
  }
  return resultado;
}

/** Cada aparición de la etiqueta: dónde empieza, dónde termina y qué tiene adentro. */
function* recorrer(
  xml: string,
  etiqueta: string,
): Generator<{ inicio: number; fin: number; contenido: string }> {
  // El largo de los atributos y del prefijo va acotado: así cada intento de
  // calce cuesta lo mismo, por largo que sea el archivo.
  const apertura = new RegExp(`<(?:\\w{1,30}:)?${etiqueta}(?=[\\s/>])[^<>]{0,500}>`, 'g');
  const cierre = new RegExp(`</(?:\\w{1,30}:)?${etiqueta}\\s*>`, 'g');
  for (;;) {
    const abre = apertura.exec(xml);
    if (abre === null) return;
    const desdeContenido = abre.index + abre[0].length;
    if (abre[0].endsWith('/>')) {
      yield { inicio: abre.index, fin: desdeContenido, contenido: '' };
      continue;
    }
    cierre.lastIndex = desdeContenido;
    const cierra = cierre.exec(xml);
    // Sin cierre para esta, tampoco lo hay para las que siguen: se termina acá
    // en vez de recorrer el resto del archivo una vez por cada apertura.
    if (cierra === null) return;
    yield {
      inicio: abre.index,
      fin: cierra.index + cierra[0].length,
      contenido: xml.slice(desdeContenido, cierra.index),
    };
    apertura.lastIndex = cierra.index + cierra[0].length;
  }
}

function todos(xml: string, etiqueta: string): string[] {
  return [...recorrer(xml, etiqueta)].map((b) => b.contenido);
}

function primero(xml: string, etiqueta: string): string | undefined {
  for (const bloque of recorrer(xml, etiqueta)) return bloque.contenido;
  return undefined;
}

function valor(xml: string, etiqueta: string): string | undefined {
  const crudo = primero(xml, etiqueta);
  if (crudo === undefined) return undefined;
  const texto = decodificar(crudo).trim();
  return texto === '' ? undefined : texto;
}

/** Lo que cabe en un entero de Postgres, con margen. */
const MONTO_MAXIMO = 2_000_000_000;

function esFechaReal(texto: string): boolean {
  const partes = /^(\d{4})-(\d{2})-(\d{2})$/.exec(texto);
  if (partes === null) return false;
  const [anio, mes, dia] = [Number(partes[1]), Number(partes[2]), Number(partes[3])];
  const fecha = new Date(Date.UTC(anio, mes - 1, dia));
  return fecha.getUTCFullYear() === anio && fecha.getUTCMonth() === mes - 1 && fecha.getUTCDate() === dia;
}

/** El carácter nulo no tiene nada que hacer en un XML, y Postgres no lo guarda. */
function sinNulos(xml: string): string {
  return xml.replace(/\u0000/g, '');
}

function decodificar(texto: string): string {
  const cdata = /^\s*<!\[CDATA\[([\s\S]*)\]\]>\s*$/.exec(texto);
  if (cdata) return cdata[1];
  return texto
    .replace(/&#x([0-9a-f]{1,6});/gi, (entidad, hex: string) => caracter(parseInt(hex, 16), entidad))
    .replace(/&#(\d{1,7});/g, (entidad, dec: string) => caracter(parseInt(dec, 10), entidad))
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
}

/** Una entidad numérica fuera de Unicode se deja como vino, en vez de reventar. */
function caracter(codigo: number, original: string): string {
  return codigo <= 0x10ffff ? String.fromCodePoint(codigo) : original;
}

function numero(texto: string | undefined): number | null {
  if (texto === undefined) return null;
  const n = Number(texto);
  return Number.isFinite(n) ? n : null;
}

function entero(texto: string | undefined): number | null {
  const n = numero(texto);
  return n === null ? null : Math.round(n);
}
