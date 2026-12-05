/**
 * LEER UN ENVÍO QUE LLEGÓ DE AFUERA.
 *
 * Para contestarle a quien nos emitió un documento hay que repetirle qué fue lo
 * que llegó: tipo, folio, fecha, RUT y monto de cada documento, más el `ID` del
 * envío. Nada de eso lo sabemos nosotros; viene adentro del archivo.
 *
 * POR QUÉ SE LEE CON EXPRESIONES Y NO CON UN PARSER: el resto del módulo arma
 * los XML del SII a mano, por la misma razón por la que los arma así (el orden y
 * los saltos importan al firmar). Meter un parser acá agregaría una dependencia
 * que procesa entrada ajena para sacar diez campos de un formato rígido.
 *
 * LO QUE ESTO NO HACE, Y HAY QUE TENER PRESENTE: no valida la firma, no valida
 * el esquema y no sabe si el envío ya llegó antes. Esas tres cosas deciden el
 * estado de la recepción, y las decide `dictaminarEnvio` con lo que le pasen.
 */

export interface DocumentoDelEnvio {
  tipoDte: number;
  folio: number;
  fechaEmision: Date;
  rutEmisor: string;
  rutReceptor: string;
  montoTotal: number;
}

export interface EnvioLeido {
  /** El `ID` del `<SetDTE>`, que hay que devolver en el acuse. */
  setDteId: string;
  /** El emisor declarado en la carátula. */
  rutEmisor?: string;
  /** A quién iba dirigido. Si no somos nosotros, el envío se rechaza. */
  rutReceptor?: string;
  /** El digest de la firma del envío. */
  digest?: string;
  documentos: DocumentoDelEnvio[];
}

export class EnvioIlegibleError extends Error {}

/** Saca del envío lo que hace falta para contestarlo. */
export function leerEnvioDte(xml: string): EnvioLeido {
  const setDteId = atributoId(xml, 'SetDTE');
  if (setDteId === undefined) {
    throw new EnvioIlegibleError('el archivo no trae un <SetDTE> con ID');
  }

  const caratula = entre(xml, 'Caratula');

  return {
    setDteId,
    rutEmisor: caratula ? valor(caratula, 'RutEmisor') : undefined,
    rutReceptor: caratula ? valor(caratula, 'RutReceptor') : undefined,
    digest: digestDelEnvio(xml),
    documentos: documentosDe(xml),
  };
}

/** Cada `<DTE>` del envío, ya reducido a los seis campos que se contestan. */
function documentosDe(xml: string): DocumentoDelEnvio[] {
  const documentos: DocumentoDelEnvio[] = [];

  for (const bloque of xml.split(/<DTE[\s>]/).slice(1)) {
    const tipo = valor(bloque, 'TipoDTE');
    const folio = valor(bloque, 'Folio');
    if (tipo === undefined || folio === undefined) continue;

    documentos.push({
      tipoDte: Number(tipo),
      folio: Number(folio),
      fechaEmision: enFecha(valor(bloque, 'FchEmis')),
      rutEmisor: valor(bloque, 'RUTEmisor') ?? '',
      rutReceptor: valor(bloque, 'RUTRecep') ?? '',
      montoTotal: Number(valor(bloque, 'MntTotal') ?? 0),
    });
  }

  return documentos;
}

/**
 * El digest de la firma DEL ENVÍO, no la de cada documento. Es la última, la
 * que cuelga del `</SetDTE>`, y por eso se busca después de ahí.
 */
function digestDelEnvio(xml: string): string | undefined {
  const corte = xml.lastIndexOf('</SetDTE>');
  return valor(corte === -1 ? xml : xml.slice(corte), 'DigestValue');
}

function atributoId(xml: string, etiqueta: string): string | undefined {
  return new RegExp(`<${etiqueta}[^>]*\\bID="([^"]*)"`).exec(xml)?.[1];
}

function entre(xml: string, etiqueta: string): string | undefined {
  return new RegExp(`<${etiqueta}[^>]*>([\\s\\S]*?)</${etiqueta}>`).exec(xml)?.[1];
}

function valor(xml: string, etiqueta: string): string | undefined {
  const texto = new RegExp(`<${etiqueta}>([^<]*)</${etiqueta}>`).exec(xml)?.[1];
  return texto === undefined ? undefined : texto.trim();
}

/** Una fecha 'AAAA-MM-DD' del SII, en hora local y no en UTC. */
function enFecha(texto: string | undefined): Date {
  const partes = /^(\d{4})-(\d{2})-(\d{2})/.exec(texto ?? '');
  if (partes === null) return new Date(NaN);
  return new Date(Number(partes[1]), Number(partes[2]) - 1, Number(partes[3]));
}
