import { momentoChileno } from '../../../../../../shared/domain/dia-chileno';

/**
 * EL RECIBO DE MERCADERÍAS O SERVICIOS PRESTADOS.
 *
 * Es la tercera pieza del intercambio, y la única con efecto en la cobranza: no
 * dice "me llegó el archivo" ni "estoy de acuerdo con la factura", dice **"la
 * mercadería llegó"**. Con ese acuse firmado, la factura queda como título
 * ejecutivo y el emisor puede cederla (Ley 19.983).
 *
 * Por eso el texto de la declaración es FIJO: lo impone el esquema, palabra por
 * palabra, y es el que le da valor legal al recibo. No se traduce, no se
 * corrige, no se le sacan los acentos que no tiene.
 *
 * CADA RECIBO SE FIRMA POR SEPARADO, y el conjunto se firma otra vez. Suena
 * redundante hasta que se piensa para qué: cada recibo puede cederse solo, así
 * que cada uno tiene que valer por sí mismo fuera del sobre que lo trajo.
 */

const SALTO = '\r\n';

/** Los dos espacios de nombres que los elementos heredan del sobre. */
export const ESPACIOS_DE_NOMBRES_DEL_RECIBO = [
  { prefijo: '', uri: 'http://www.sii.cl/SiiDte' },
  { prefijo: 'xsi', uri: 'http://www.w3.org/2001/XMLSchema-instance' },
];

/**
 * El texto de la Ley 19.983, tal como lo fija el esquema. Cualquier diferencia,
 * incluida una tilde de más, invalida el recibo.
 */
export const DECLARACION_DE_LA_LEY =
  'El acuse de recibo que se declara en este acto, de acuerdo a lo dispuesto ' +
  'en la letra b) del Art. 4, y la letra c) del Art. 5 de la Ley 19.983, ' +
  'acredita que la entrega de mercaderias o servicio(s) prestado(s) ha(n) sido ' +
  'recibido(s).';

export interface DatosDelRecibo {
  tipoDte: number;
  folio: number;
  fechaEmision: Date;
  rutEmisor: string;
  rutReceptor: string;
  montoTotal: number;
  /** Dónde se recibió la mercadería. Es un dato del mundo real, no del sistema. */
  recinto: string;
  /** Quién firma el recibo, que es una persona, no la empresa. */
  rutFirma: string;
  /** El identificador al que apunta la firma de ESTE recibo. */
  id: string;
  momento?: Date;
}

export interface CaratulaDelSetDeRecibos {
  /** Quien recibió la mercadería y firma. */
  rutResponde: string;
  /** Quien la entregó y emitió el documento. */
  rutRecibe: string;
  contacto?: { nombre?: string; telefono?: string; correo?: string };
}

/** El `<DocumentoRecibo>`, que es exactamente lo que se firma. */
export function construirDocumentoRecibo(datos: DatosDelRecibo): string {
  return [
    `<DocumentoRecibo ID="${datos.id}">`,
    `<TipoDoc>${datos.tipoDte}</TipoDoc>`,
    `<Folio>${datos.folio}</Folio>`,
    `<FchEmis>${enFecha(datos.fechaEmision)}</FchEmis>`,
    `<RUTEmisor>${datos.rutEmisor}</RUTEmisor>`,
    `<RUTRecep>${datos.rutReceptor}</RUTRecep>`,
    `<MntTotal>${Math.round(datos.montoTotal)}</MntTotal>`,
    `<Recinto>${escapar(recortar(datos.recinto, 80))}</Recinto>`,
    `<RutFirma>${datos.rutFirma}</RutFirma>`,
    `<Declaracion>${DECLARACION_DE_LA_LEY}</Declaracion>`,
    `<TmstFirmaRecibo>${enFechaYHora(datos.momento ?? new Date())}</TmstFirmaRecibo>`,
    '</DocumentoRecibo>',
  ].join(SALTO);
}

/** Un recibo suelto, ya firmado. Así viaja adentro del set. */
export function envolverRecibo(documentoRecibo: string, firma: string): string {
  return ['<Recibo version="1.0">', documentoRecibo, firma, '</Recibo>'].join(SALTO);
}

/** El `<SetRecibos>` con todos los recibos adentro. Se firma entero. */
export function construirSetDeRecibos(partes: {
  caratula: CaratulaDelSetDeRecibos;
  recibos: string[];
  id: string;
  momento?: Date;
}): string {
  const c = partes.caratula;
  return [
    `<SetRecibos ID="${partes.id}">`,
    '<Caratula version="1.0">',
    `<RutResponde>${c.rutResponde}</RutResponde>`,
    `<RutRecibe>${c.rutRecibe}</RutRecibe>`,
    ...(c.contacto?.nombre ? [`<NmbContacto>${escapar(recortar(c.contacto.nombre, 40))}</NmbContacto>`] : []),
    ...(c.contacto?.telefono ? [`<FonoContacto>${escapar(recortar(c.contacto.telefono, 20))}</FonoContacto>`] : []),
    ...(c.contacto?.correo ? [`<MailContacto>${escapar(recortar(c.contacto.correo, 80))}</MailContacto>`] : []),
    `<TmstFirmaEnv>${enFechaYHora(partes.momento ?? new Date())}</TmstFirmaEnv>`,
    '</Caratula>',
    ...partes.recibos,
    '</SetRecibos>',
  ].join(SALTO);
}

/** El envío completo, con el set ya firmado adentro. */
export function envolverEnvioRecibos(setRecibos: string, firma: string): string {
  return [
    '<?xml version="1.0" encoding="ISO-8859-1"?>',
    '<EnvioRecibos xmlns="http://www.sii.cl/SiiDte"' +
      ' xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"' +
      ' xsi:schemaLocation="http://www.sii.cl/SiiDte EnvioRecibos_v10.xsd"' +
      ' version="1.0">',
    setRecibos,
    firma,
    '</EnvioRecibos>',
  ].join(SALTO);
}

/**
 * La fecha del documento RECIBIDO, que `envio-dte.lector` leyó del XML ajeno
 * como medianoche local: se devuelve tal cual llegó. No es un instante, así que
 * no pasa por la hora de Chile como las marcas de firma.
 */
function enFecha(fecha: Date): string {
  const mes = String(fecha.getMonth() + 1).padStart(2, '0');
  const dia = String(fecha.getDate()).padStart(2, '0');
  return `${fecha.getFullYear()}-${mes}-${dia}`;
}

/** En hora de Chile, no la del servidor, que en producción es UTC (F2.1 del 01-12). */
function enFechaYHora(momento: Date): string {
  return momentoChileno(momento);
}

function escapar(texto: string): string {
  return texto.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function recortar(texto: string, largo: number): string {
  return texto.length <= largo ? texto : texto.slice(0, largo);
}
