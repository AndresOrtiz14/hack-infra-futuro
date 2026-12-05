import { momentoChileno } from '../../../../../../shared/domain/dia-chileno';

/**
 * LAS DOS RESPUESTAS DEL INTERCAMBIO.
 *
 * Cuando alguien le emite una factura a un cliente nuestro, el documento llega
 * por correo a la casilla de intercambio. El receptor está obligado a contestar,
 * y contesta dos cosas distintas que viven en el mismo esquema y se confunden:
 *
 *  1. EL ACUSE DEL ENVÍO (`RecepcionEnvio`): "me llegó el archivo, está entero,
 *     la firma valida y el RUT receptor soy yo". Es automático y no opina del
 *     contenido. Se contesta siempre, incluso para rechazar el archivo.
 *
 *  2. LA ACEPTACIÓN O EL RECLAMO (`ResultadoDTE`): "estoy de acuerdo con lo que
 *     dice ese documento". Eso ya es comercial, no técnico, y tiene plazo legal:
 *     pasados 8 días corridos sin reclamo, la factura se da por aceptada y queda
 *     como título ejecutivo (Ley 19.983).
 *
 * El recibo de mercaderías, que es la tercera pieza, vive en `recibo-xml.builder`.
 *
 * En la certificación, el SII manda documentos a la casilla declarada y espera
 * las respuestas en `SII_dte_intercambio@sii.cl`. En la vida real la respuesta
 * va al correo de intercambio de quien emitió.
 */

const SALTO = '\r\n';

/** Los dos espacios de nombres que el `<Resultado>` hereda al firmarse. */
export const ESPACIOS_DE_NOMBRES_DE_LA_RESPUESTA = [
  { prefijo: '', uri: 'http://www.sii.cl/SiiDte' },
  { prefijo: 'xsi', uri: 'http://www.w3.org/2001/XMLSchema-instance' },
];

/** Cómo llegó el archivo. Los códigos y las glosas son del esquema del SII. */
export const RECEPCION_DEL_ENVIO = {
  CONFORME: 0,
  ERROR_DE_ESQUEMA: 1,
  ERROR_DE_FIRMA: 2,
  RUT_RECEPTOR_NO_CORRESPONDE: 3,
  ARCHIVO_REPETIDO: 90,
  ARCHIVO_ILEGIBLE: 91,
  OTROS: 99,
} as const;

export const GLOSA_DE_RECEPCION_DEL_ENVIO: Record<number, string> = {
  0: 'Envio Recibido Conforme',
  1: 'Envio Rechazado - Error de Schema',
  2: 'Envio Rechazado - Error de Firma',
  3: 'Envio Rechazado - RUT Receptor No Corresponde',
  90: 'Envio Rechazado - Archivo Repetido',
  91: 'Envio Rechazado - Archivo Ilegible',
  99: 'Envio Rechazado - Otros',
};

/** Cómo llegó cada documento dentro del archivo. */
export const RECEPCION_DEL_DTE = {
  RECIBIDO: 0,
  ERROR_DE_FIRMA: 1,
  ERROR_EN_RUT_EMISOR: 2,
  ERROR_EN_RUT_RECEPTOR: 3,
  DTE_REPETIDO: 4,
  OTROS: 99,
} as const;

export const GLOSA_DE_RECEPCION_DEL_DTE: Record<number, string> = {
  0: 'DTE Recibido OK',
  1: 'DTE No Recibido - Error de Firma',
  2: 'DTE No Recibido - Error en RUT Emisor',
  3: 'DTE No Recibido - Error en RUT Receptor',
  4: 'DTE No Recibido - DTE Repetido',
  99: 'DTE No Recibido - Otros',
};

/** Qué se opina del contenido. Esto es lo que tiene efecto legal. */
export const APROBACION_COMERCIAL = {
  ACEPTADO: 0,
  ACEPTADO_CON_DISCREPANCIAS: 1,
  RECHAZADO: 2,
} as const;

/**
 * OJO: estas NO son las del esquema. El esquema documenta "DTE Aceptado OK",
 * pero el formato oficial es explícito sobre qué escribir en este campo:
 * "Indicar Glosa: ACEPTADO OK, o ACEPTADO CON DISCREPANCIAS, o RECHAZADO e
 * indicar adicionalmente el motivo". Manda el formato, que es el que describe
 * el campo; el esquema solo documenta el código.
 *
 * Y si el rechazo es de los de la Ley 19.983, la glosa tiene que decirlo con
 * todas sus letras: es el texto el que produce el efecto legal, no el código.
 */
export const GLOSA_DE_APROBACION_COMERCIAL: Record<number, string> = {
  0: 'ACEPTADO OK',
  1: 'ACEPTADO CON DISCREPANCIAS',
  2: 'RECHAZADO',
};

export interface ContactoDeLaRespuesta {
  nombre?: string;
  telefono?: string;
  correo?: string;
}

export interface CaratulaDeLaRespuesta {
  /** Quien contesta: el receptor del documento. */
  rutResponde: string;
  /** Quien recibe la respuesta: el que emitió el documento. */
  rutRecibe: string;
  /** Correlativo nuestro. Identifica esta respuesta y no se repite. */
  idRespuesta: number;
  contacto?: ContactoDeLaRespuesta;
}

/** Un documento, tal como venía en el archivo. */
export interface DocumentoDelEnvio {
  tipoDte: number;
  folio: number;
  fechaEmision: Date;
  rutEmisor: string;
  rutReceptor: string;
  montoTotal: number;
}

export interface DteRecibido extends DocumentoDelEnvio {
  estado: number;
  /** Si no se pasa, se usa la glosa oficial del estado. */
  glosa?: string;
}

export interface EnvioRecibido {
  /** El nombre del archivo que llegó, tal cual. */
  nombreArchivo: string;
  fechaRecepcion: Date;
  /**
   * Número que inventa QUIEN RECIBE para identificar este envío. No viene en el
   * archivo: es nuestro, y es el que después hay que repetir en la aceptación.
   */
  codigoEnvio: number;
  /** El `ID` del `<SetDTE>` que venía adentro. */
  envioDteId: string;
  /** El digest de la firma del envío. Condicional: solo si venía. */
  digest?: string;
  /**
   * EL EMISOR Y EL RECEPTOR DEL ENVÍO VAN SIEMPRE. El esquema los declara
   * opcionales y el formato oficial los marca obligatorios, que es la misma
   * trampa de siempre: el esquema describe la forma, el formato manda.
   */
  rutEmisor: string;
  rutReceptor: string;
  estado: number;
  glosa?: string;
  documentos: DteRecibido[];
}

export interface DteResuelto extends DocumentoDelEnvio {
  /** El mismo `codigoEnvio` con que se acusó el archivo. */
  codigoEnvio: number;
  estado: number;
  glosa?: string;
  /**
   * Por qué se reclama. El formato lo describe como número de 3 dígitos "para
   * ser codificado a futuro", pero el esquema lo declara `negativeInteger`, así
   * que va NEGATIVO o el archivo no valida. Entre los dos gana el que valida.
   */
  codigoRechazo?: number;
}

export interface PartesDeLaRespuesta {
  caratula: CaratulaDeLaRespuesta;
  /** El identificador al que apunta la firma. */
  id: string;
  /** La hora de la firma. Se puede fijar para poder comparar dos respuestas. */
  momento?: Date;
}

/** El acuse de recibo del ENVÍO: qué llegó y en qué estado. */
export function construirAcuseDelEnvio(
  partes: PartesDeLaRespuesta & { envios: EnvioRecibido[] },
): string {
  return [
    `<Resultado ID="${partes.id}">`,
    // El número de detalles cuenta ENVÍOS acá, y DOCUMENTOS en la respuesta
    // comercial. Mismo campo, dos significados: lo dice el propio esquema.
    caratula(partes.caratula, partes.envios.length, partes.momento ?? new Date()),
    ...partes.envios.map(envioRecibido),
    '</Resultado>',
  ].join(SALTO);
}

/** La aceptación o el reclamo del CONTENIDO de cada documento. */
export function construirRespuestaComercial(
  partes: PartesDeLaRespuesta & { documentos: DteResuelto[] },
): string {
  return [
    `<Resultado ID="${partes.id}">`,
    caratula(partes.caratula, partes.documentos.length, partes.momento ?? new Date()),
    ...partes.documentos.map(dteResuelto),
    '</Resultado>',
  ].join(SALTO);
}

/** La respuesta completa, con el resultado ya firmado adentro. */
export function envolverRespuesta(resultado: string, firma: string): string {
  return [
    '<?xml version="1.0" encoding="ISO-8859-1"?>',
    '<RespuestaDTE xmlns="http://www.sii.cl/SiiDte"' +
      ' xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"' +
      ' xsi:schemaLocation="http://www.sii.cl/SiiDte RespuestaEnvioDTE_v10.xsd"' +
      ' version="1.0">',
    resultado,
    firma,
    '</RespuestaDTE>',
  ].join(SALTO);
}

function caratula(c: CaratulaDeLaRespuesta, detalles: number, momento: Date): string {
  return [
    '<Caratula version="1.0">',
    `<RutResponde>${c.rutResponde}</RutResponde>`,
    `<RutRecibe>${c.rutRecibe}</RutRecibe>`,
    `<IdRespuesta>${c.idRespuesta}</IdRespuesta>`,
    `<NroDetalles>${detalles}</NroDetalles>`,
    ...(c.contacto?.nombre ? [`<NmbContacto>${escapar(recortar(c.contacto.nombre, 40))}</NmbContacto>`] : []),
    ...(c.contacto?.telefono ? [`<FonoContacto>${escapar(recortar(c.contacto.telefono, 20))}</FonoContacto>`] : []),
    ...(c.contacto?.correo ? [`<MailContacto>${escapar(recortar(c.contacto.correo, 80))}</MailContacto>`] : []),
    `<TmstFirmaResp>${enFechaYHora(momento)}</TmstFirmaResp>`,
    '</Caratula>',
  ].join(SALTO);
}

function envioRecibido(e: EnvioRecibido): string {
  return [
    '<RecepcionEnvio>',
    `<NmbEnvio>${escapar(recortar(e.nombreArchivo, 30))}</NmbEnvio>`,
    `<FchRecep>${enFechaYHora(e.fechaRecepcion)}</FchRecep>`,
    `<CodEnvio>${e.codigoEnvio}</CodEnvio>`,
    `<EnvioDTEID>${escapar(e.envioDteId)}</EnvioDTEID>`,
    ...(e.digest ? [`<Digest>${e.digest}</Digest>`] : []),
    `<RutEmisor>${e.rutEmisor}</RutEmisor>`,
    `<RutReceptor>${e.rutReceptor}</RutReceptor>`,
    `<EstadoRecepEnv>${e.estado}</EstadoRecepEnv>`,
    `<RecepEnvGlosa>${escapar(e.glosa ?? GLOSA_DE_RECEPCION_DEL_ENVIO[e.estado] ?? '')}</RecepEnvGlosa>`,
    ...(e.documentos.length > 0 ? [`<NroDTE>${e.documentos.length}</NroDTE>`] : []),
    ...e.documentos.map(dteRecibido),
    '</RecepcionEnvio>',
  ].join(SALTO);
}

function dteRecibido(d: DteRecibido): string {
  return [
    '<RecepcionDTE>',
    ...documento(d),
    `<EstadoRecepDTE>${d.estado}</EstadoRecepDTE>`,
    `<RecepDTEGlosa>${escapar(d.glosa ?? GLOSA_DE_RECEPCION_DEL_DTE[d.estado] ?? '')}</RecepDTEGlosa>`,
    '</RecepcionDTE>',
  ].join(SALTO);
}

function dteResuelto(d: DteResuelto): string {
  return [
    '<ResultadoDTE>',
    ...documento(d),
    `<CodEnvio>${d.codigoEnvio}</CodEnvio>`,
    `<EstadoDTE>${d.estado}</EstadoDTE>`,
    `<EstadoDTEGlosa>${escapar(d.glosa ?? GLOSA_DE_APROBACION_COMERCIAL[d.estado] ?? '')}</EstadoDTEGlosa>`,
    // El motivo del reclamo va NEGATIVO, y solo tiene sentido si se reclamó.
    ...(d.codigoRechazo !== undefined ? [`<CodRchDsc>${d.codigoRechazo}</CodRchDsc>`] : []),
    '</ResultadoDTE>',
  ].join(SALTO);
}

/** Los seis campos que identifican un documento, siempre en este orden. */
function documento(d: DocumentoDelEnvio): string[] {
  return [
    `<TipoDTE>${d.tipoDte}</TipoDTE>`,
    `<Folio>${d.folio}</Folio>`,
    `<FchEmis>${enFecha(d.fechaEmision)}</FchEmis>`,
    `<RUTEmisor>${d.rutEmisor}</RUTEmisor>`,
    `<RUTRecep>${d.rutReceptor}</RUTRecep>`,
    `<MntTotal>${Math.round(d.montoTotal)}</MntTotal>`,
  ];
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
