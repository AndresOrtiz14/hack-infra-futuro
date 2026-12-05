import { momentoChileno } from '../../../../../../shared/domain/dia-chileno';

/**
 * EL SOBRE, QUE ES LA UNIDAD QUE DE VERDAD VIAJA AL SII.
 *
 * Los documentos no se mandan de a uno: van agrupados en un sobre, con una
 * carátula que dice quién emite, quién envía, y cuántos documentos de cada tipo
 * lleva adentro. El SII contesta UN número de seguimiento por sobre, no por
 * documento, y de ahí sale todo el ahorro de consultas del sistema.
 *
 * Hay dos sobres distintos según lo que lleven, y no son intercambiables:
 * `EnvioBOLETA` para boletas, `EnvioDTE` para el resto.
 *
 * LA FORMA SE LEYÓ DE UN SOBRE REAL, no del instructivo: el 13-08-2026 se le
 * mandó a SimpleAPI un documento nuestro y se copió la estructura del sobre que
 * devolvió, que es un sobre que el SII acepta.
 *
 * OJO CON UNA DIFERENCIA QUE SE ESCAPA: la declaración del sobre dice
 * `ISO-8859-1` en mayúsculas, y la del documento `iso-8859-1` en minúsculas.
 * No es lo mismo texto, y como todo esto se firma byte a byte, conviene
 * copiarlo tal cual en vez de "arreglarlo".
 */

const SALTO = '\r\n';

/** El RUT del SII como receptor del sobre. No es un dato configurable. */
export const RUT_DEL_SII = '60803000-K';

/** Los dos espacios de nombres del sobre, que el `<SetDTE>` hereda al firmarse. */
export const ESPACIOS_DE_NOMBRES_DEL_SOBRE = [
  { prefijo: '', uri: 'http://www.sii.cl/SiiDte' },
  { prefijo: 'xsi', uri: 'http://www.w3.org/2001/XMLSchema-instance' },
];

export interface PartesDelSobre {
  /** RUT de la empresa que emite los documentos. */
  rutEmisor: string;
  /**
   * RUT de quien manda el sobre, que es el DUEÑO DEL CERTIFICADO y no la
   * empresa. En una sociedad es el representante legal, así que casi nunca
   * coinciden.
   */
  rutEnvia: string;
  /** De la resolución del SII que autoriza al emisor. Van en la carátula. */
  fechaResolucion: string;
  numeroResolucion: number;
  /** Los `<DTE>` completos, sin su declaración de XML. */
  documentos: string[];
  /** Qué tipo de documento va adentro y cuántos. */
  tipoDte: number;
  /**
   * Cuando el sobre mezcla tipos (boletas 39 con notas de crédito 61 en el
   * mismo EnvioBOLETA), un `<SubTotDTE>` por tipo: el SII contrasta ese
   * inventario contra lo que encuentra adentro y un solo bloque con la suma
   * total no cuadra. Si falta, vale `tipoDte` con el total, que es el caso de
   * siempre y el que cubren los sobres reales contra los que se verificó esto.
   */
  tipos?: { tipoDte: number; cantidad: number }[];
  esBoleta: boolean;
  /**
   * A QUIÉN VA EL SOBRE. Ausente es el SII, que es el sobre de siempre y el
   * único que viaja al SII: este campo no cambia nada de ese envío.
   *
   * Lo pone solo el sobre de INTERCAMBIO, el que se le manda al cliente por
   * correo con su factura: ahí el receptor de la carátula es él.
   */
  rutReceptor?: string;
  /** El identificador del `<SetDTE>`, al que apunta la firma del sobre. */
  id: string;
  /** El momento de la carátula. Parámetro para poder compararlo y testearlo. */
  momento: Date;
}

/** El `<SetDTE>` solo, que es exactamente lo que se firma. */
export function construirSetDte(partes: PartesDelSobre): string {
  const bloques = [`<SetDTE ID="${partes.id}">`, construirCaratula(partes), ...partes.documentos];
  // El cierre va PEGADO al último documento, sin salto en medio. No es capricho
  // ni estética: es como lo escribe el proveedor cuyos sobres el SII acepta, y
  // acá cada byte entra en el resumen que se firma. Copiarlo tal cual es más
  // barato que averiguar si el SII tolera la otra forma.
  return `${bloques.join(SALTO)}</SetDTE>`;
}

/** El sobre completo, con el `<SetDTE>` ya firmado adentro. */
export function envolverSetDte(setDte: string, firma: string, esBoleta: boolean): string {
  const raiz = esBoleta ? 'EnvioBOLETA' : 'EnvioDTE';
  const esquema = esBoleta ? 'EnvioBOLETA_v11.xsd' : 'EnvioDTE_v10.xsd';
  const apertura =
    `<${raiz} xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"` +
    ` xsi:schemaLocation="http://www.sii.cl/SiiDte ${esquema}"` +
    ` version="1.0" xmlns="http://www.sii.cl/SiiDte">`;

  return [
    '<?xml version="1.0" encoding="ISO-8859-1"?>',
    apertura,
    setDte,
    firma,
    `</${raiz}>`,
  ].join(SALTO);
}

function construirCaratula(partes: PartesDelSobre): string {
  // El sobre lleva su propio inventario: el SII contrasta lo declarado acá
  // contra lo que encuentra adentro, y si no cuadra rechaza el sobre entero.
  const tipos = partes.tipos ?? [{ tipoDte: partes.tipoDte, cantidad: partes.documentos.length }];
  const subtotales = tipos.flatMap((t) => [
    '<SubTotDTE>',
    `<TpoDTE>${t.tipoDte}</TpoDTE>`,
    `<NroDTE>${t.cantidad}</NroDTE>`,
    '</SubTotDTE>',
  ]);
  const campos = [
    `<RutEmisor>${partes.rutEmisor}</RutEmisor>`,
    `<RutEnvia>${partes.rutEnvia}</RutEnvia>`,
    `<RutReceptor>${partes.rutReceptor ?? RUT_DEL_SII}</RutReceptor>`,
    `<FchResol>${partes.fechaResolucion}</FchResol>`,
    `<NroResol>${partes.numeroResolucion}</NroResol>`,
    `<TmstFirmaEnv>${enFechaYHora(partes.momento)}</TmstFirmaEnv>`,
    ...subtotales,
  ];
  return ['<Caratula version="1.0">', ...campos, '</Caratula>'].join(SALTO);
}

/** En hora de Chile, no la del servidor, que en producción es UTC (F2.1 del 01-12). */
function enFechaYHora(momento: Date): string {
  return momentoChileno(momento);
}
