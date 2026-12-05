import { diaChileno, momentoChileno } from '../../../../../../shared/domain/dia-chileno';

/**
 * EL LIBRO DE GUÍAS DE DESPACHO.
 *
 * Es primo del libro de compras y ventas, pero no es el mismo: tiene su propio
 * esquema (`LibroGuia_v10.xsd`), su propia carátula y su propio resumen. Por eso
 * vive aparte de `libro-xml.builder.ts` en vez de compartirle las funciones: lo
 * único que comparten es el envoltorio y la firma.
 *
 * QUÉ RESPONDE ESTE LIBRO. Una guía de despacho mueve mercadería, y esa
 * mercadería puede o no ser una venta. El SII quiere saber, del período:
 *
 *   - cuántas guías fueron venta y por cuánto      → `TotGuiaVenta` / `TotMntGuiaVta`
 *   - cuántas se anularon                          → `TotGuiaAnulada`
 *   - cuántas movieron cosas sin vender, y de qué clase → `TotTraslado`
 *
 * Una guía de venta que después se facturó igual suma en `TotMntGuiaVta`: lo que
 * evita que el IVA se cobre dos veces es la referencia a la factura, no restarle
 * el monto. Eso sale de un libro real que el SII ya aceptó, no del esquema.
 *
 * `TipoLibro` acá solo admite `ESPECIAL`: este libro no se manda todos los
 * meses, se manda cuando el Servicio lo pide, y por eso la carátula exige el
 * folio de esa notificación.
 */

const SALTO = '\r\n';

export interface CaratulaDelLibroDeGuias {
  rutEmisor: string;
  /** El dueño del certificado, que casi nunca es la empresa. */
  rutEnvia: string;
  /** El período tributario, en 'AAAA-MM'. */
  periodo: string;
  fechaResolucion: string;
  numeroResolucion: number;
  /**
   * El folio de la notificación con que el SII pidió el libro. En certificación
   * no hay notificación, y va 1.
   */
  folioNotificacion: number;
  tipoEnvio?: 'TOTAL' | 'PARCIAL' | 'FINAL' | 'AJUSTE';
}

/** Las guías que movieron cosas sin vender, agrupadas por motivo. */
export interface TrasladoDelPeriodo {
  /** `TpoTraslado`: 2 venta por efectuar, 5 traslado interno, 7 devolución... */
  tipoTraslado: number;
  cantidadGuias: number;
  montoGuias?: number;
}

export interface ResumenDeGuias {
  /** Folios que se anularon antes de mandarlos al SII. */
  foliosAnulados?: number;
  /** Guías que se anularon después de mandarlas. */
  guiasAnuladas?: number;
  guiasDeVenta: number;
  montoGuiasDeVenta: number;
  montoModificado?: number;
  traslados: TrasladoDelPeriodo[];
}

export interface GuiaDelLibro {
  folio: number;
  /** 1 anulada antes de enviarla, 2 después, 3 recibida en parte. */
  anulado?: 1 | 2 | 3;
  /** 1 agrega, 2 elimina. Se agrega, salvo que se esté corrigiendo un libro. */
  operacion?: 1 | 2;
  /** `TpoOper`: 1 venta, 5 traslado interno, 7 devolución... */
  tipoOperacion?: number;
  fecha?: Date;
  /** En un traslado interno es el propio emisor: nadie le vende a nadie. */
  rutContraparte?: string;
  razonSocialContraparte?: string;
  montoNeto?: number;
  /** El 19, cuando hay IVA. Sin impuesto no se escribe. */
  tasaImpuesto?: number;
  iva?: number;
  montoTotal?: number;
  montoModificado?: number;
  /** La factura que facturó esta guía, si se facturó en el período. */
  referencia?: { tipoDoc: number; folio: number; fecha: Date };
}

export interface PartesDelLibroDeGuias {
  caratula: CaratulaDelLibroDeGuias;
  resumen?: ResumenDeGuias;
  guias: GuiaDelLibro[];
  /** El identificador al que apunta la firma. */
  id: string;
  /** La hora de la firma. Se puede fijar para poder comparar dos libros. */
  momento?: Date;
}

/** El `<EnvioLibro>` de guías, que es exactamente lo que se firma. */
export function construirEnvioLibroDeGuias(partes: PartesDelLibroDeGuias): string {
  return [
    `<EnvioLibro ID="${partes.id}">`,
    caratula(partes.caratula),
    ...(partes.resumen ? [resumen(partes.resumen)] : []),
    ...partes.guias.map(guia),
    `<TmstFirma>${enFechaYHora(partes.momento ?? new Date())}</TmstFirma>`,
    '</EnvioLibro>',
  ].join(SALTO);
}

/** El libro completo, con el envío ya firmado adentro. */
export function envolverLibroDeGuias(envioLibro: string, firma: string): string {
  return [
    '<?xml version="1.0" encoding="ISO-8859-1"?>',
    '<LibroGuia xmlns="http://www.sii.cl/SiiDte"' +
      ' xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"' +
      ' xsi:schemaLocation="http://www.sii.cl/SiiDte LibroGuia_v10.xsd" version="1.0">',
    envioLibro,
    firma,
    '</LibroGuia>',
  ].join(SALTO);
}

function caratula(c: CaratulaDelLibroDeGuias): string {
  return [
    '<Caratula>',
    `<RutEmisorLibro>${c.rutEmisor}</RutEmisorLibro>`,
    `<RutEnvia>${c.rutEnvia}</RutEnvia>`,
    `<PeriodoTributario>${c.periodo}</PeriodoTributario>`,
    `<FchResol>${c.fechaResolucion}</FchResol>`,
    `<NroResol>${c.numeroResolucion}</NroResol>`,
    '<TipoLibro>ESPECIAL</TipoLibro>',
    ...(c.tipoEnvio ? [`<TipoEnvio>${c.tipoEnvio}</TipoEnvio>`] : []),
    `<FolioNotificacion>${c.folioNotificacion}</FolioNotificacion>`,
    '</Caratula>',
  ].join(SALTO);
}

function resumen(r: ResumenDeGuias): string {
  return [
    '<ResumenPeriodo>',
    // Los conteos van aunque sean cero: un libro que no dice cuántas anuló no
    // está diciendo que no anuló ninguna, está omitiendo el dato.
    `<TotFolAnulado>${r.foliosAnulados ?? 0}</TotFolAnulado>`,
    `<TotGuiaAnulada>${r.guiasAnuladas ?? 0}</TotGuiaAnulada>`,
    `<TotGuiaVenta>${r.guiasDeVenta}</TotGuiaVenta>`,
    `<TotMntGuiaVta>${redondear(r.montoGuiasDeVenta)}</TotMntGuiaVta>`,
    `<TotMntModificado>${redondear(r.montoModificado ?? 0)}</TotMntModificado>`,
    ...r.traslados.map(traslado),
    '</ResumenPeriodo>',
  ].join(SALTO);
}

function traslado(t: TrasladoDelPeriodo): string {
  return [
    '<TotTraslado>',
    `<TpoTraslado>${t.tipoTraslado}</TpoTraslado>`,
    `<CantGuia>${t.cantidadGuias}</CantGuia>`,
    `<MntGuia>${redondear(t.montoGuias ?? 0)}</MntGuia>`,
    '</TotTraslado>',
  ].join(SALTO);
}

function guia(g: GuiaDelLibro): string {
  const campos = [`<Folio>${g.folio}</Folio>`];
  if (g.anulado) campos.push(`<Anulado>${g.anulado}</Anulado>`);
  if (g.operacion) campos.push(`<Operacion>${g.operacion}</Operacion>`);
  if (g.tipoOperacion) campos.push(`<TpoOper>${g.tipoOperacion}</TpoOper>`);
  if (g.fecha) campos.push(`<FchDoc>${enFecha(g.fecha)}</FchDoc>`);
  if (g.rutContraparte) campos.push(`<RUTDoc>${g.rutContraparte}</RUTDoc>`);
  if (g.razonSocialContraparte) {
    campos.push(`<RznSoc>${escapar(recortar(g.razonSocialContraparte, 50))}</RznSoc>`);
  }
  campos.push(`<MntNeto>${redondear(g.montoNeto ?? 0)}</MntNeto>`);
  // La tasa se escribe SOLO si hay impuesto. El esquema la declara como
  // porcentaje con mínimo 0,01, así que un `0.00` en un traslado sin monto no
  // pasa el validador, y de todos modos no significa nada.
  if (g.tasaImpuesto) campos.push(`<TasaImp>${g.tasaImpuesto.toFixed(2)}</TasaImp>`);
  campos.push(
    `<IVA>${redondear(g.iva ?? 0)}</IVA>`,
    `<MntTotal>${redondear(g.montoTotal ?? 0)}</MntTotal>`,
    `<MntModificado>${redondear(g.montoModificado ?? 0)}</MntModificado>`,
  );
  if (g.referencia) {
    campos.push(
      `<TpoDocRef>${g.referencia.tipoDoc}</TpoDocRef>`,
      `<FolioDocRef>${g.referencia.folio}</FolioDocRef>`,
      `<FchDocRef>${enFecha(g.referencia.fecha)}</FchDocRef>`,
    );
  }
  return ['<Detalle>', ...campos, '</Detalle>'].join(SALTO);
}

/** Los montos del libro van enteros, igual que en el documento. */
function redondear(monto: number): number {
  return Math.round(monto);
}

/** El día chileno de la guía o de su factura: son instantes, igual que en el documento (F2.1). */
function enFecha(fecha: Date): string {
  return diaChileno(fecha);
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
