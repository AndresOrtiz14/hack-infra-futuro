/**
 * EL LIBRO ELECTRÓNICO DE COMPRAS Y VENTAS.
 *
 * No es un DTE. Es el resumen de un período: qué documentos se emitieron o se
 * recibieron, con sus montos, para que el SII pueda cuadrar el IVA.
 *
 * DÓNDE SE EXIGE HOY: en la certificación de factura, y solo ahí. En la
 * operación diaria lo reemplazó el Registro de Compras y Ventas, que el SII
 * arma solo con los documentos que ya recibió. Por eso esto vive del lado de la
 * certificación y no en el camino de una venta.
 *
 * LA FORMA SALE DE `LibroCV_v10.xsd`, y como en todo lo del SII, el orden de
 * los elementos no se negocia: un campo bien escrito en el lugar equivocado
 * vuelve como "extra data" sin decir cuál fue.
 */

const SALTO = '\r\n';

/** Los dos espacios de nombres que el `<EnvioLibro>` hereda al firmarse. */
export const ESPACIOS_DE_NOMBRES_DEL_LIBRO = [
  { prefijo: '', uri: 'http://www.sii.cl/SiiDte' },
  { prefijo: 'xsi', uri: 'http://www.w3.org/2001/XMLSchema-instance' },
];

export interface CaratulaDelLibro {
  rutEmisor: string;
  /** El dueño del certificado, que casi nunca es la empresa. */
  rutEnvia: string;
  /** El período tributario, en 'AAAA-MM'. */
  periodo: string;
  fechaResolucion: string;
  numeroResolucion: number;
  operacion: 'COMPRA' | 'VENTA';
  /** `MENSUAL` es el del mes; `ESPECIAL` el que pide el SII fuera de plazo. */
  tipoLibro: 'MENSUAL' | 'ESPECIAL' | 'RECTIFICA';
  /**
   * `TOTAL` lleva el detalle documento por documento. `TOTALES` lleva solo el
   * resumen, sin detalle, y es lo que se usa cuando no hubo movimiento.
   */
  tipoEnvio: 'TOTAL' | 'PARCIAL' | 'AJUSTE' | 'TOTALES';
}

/** Un renglón del resumen: un tipo de documento y lo que sumó en el período. */
export interface TotalDelTipo {
  tipoDoc: number;
  totalDocumentos: number;
  totalAnulados?: number;
  montoExento?: number;
  montoNeto?: number;
  montoIva?: number;
  /**
   * EL IVA DE USO COMÚN Y SU FACTOR. Es el IVA de una compra que sirve tanto a
   * ventas afectas como exentas: solo se recupera la proporción que declara
   * `factorProporcionalidad`. El set de certificación trae un caso con 0.60.
   */
  operacionesIvaUsoComun?: number;
  ivaUsoComun?: number;
  factorProporcionalidad?: number;
  ivaRetenidoTotal?: number;
  montoTotal: number;
}

/** Un documento del período. */
export interface LineaDelLibro {
  tipoDoc: number;
  folio: number;
  /**
   * Factura de compra: la emite el COMPRADOR, no el vendedor. En el libro hay
   * que decirlo, porque cambia quién es el emisor del documento.
   */
  esFacturaDeCompra?: boolean;
  anulado?: boolean;
  /** Entrega gratuita del proveedor: llegó mercadería sin costo. */
  sinCosto?: boolean;
  fecha: Date;
  /** La contraparte: el cliente en el libro de ventas, el proveedor en el de compras. */
  rutContraparte: string;
  razonSocialContraparte: string;
  montoExento?: number;
  montoNeto?: number;
  montoIva?: number;
  ivaUsoComun?: number;
  ivaRetenidoTotal?: number;
  montoTotal: number;
}

export interface PartesDelLibro {
  caratula: CaratulaDelLibro;
  totales: TotalDelTipo[];
  lineas: LineaDelLibro[];
  /** El identificador al que apunta la firma. */
  id: string;
  /** La hora de la firma. Se puede fijar para poder comparar dos libros. */
  momento?: Date;
}

/** El `<EnvioLibro>`, que es exactamente lo que se firma. */
export function construirEnvioLibro(partes: PartesDelLibro): string {
  const bloques = [
    `<EnvioLibro ID="${partes.id}">`,
    caratula(partes.caratula),
    ...(partes.totales.length > 0
      ? ['<ResumenPeriodo>', ...partes.totales.map(totalDelTipo), '</ResumenPeriodo>']
      : []),
    ...partes.lineas.map(linea),
    `<TmstFirma>${enFechaYHora(partes.momento ?? new Date())}</TmstFirma>`,
    '</EnvioLibro>',
  ];
  return bloques.join(SALTO);
}

/** El libro completo, con el envío ya firmado adentro. */
export function envolverLibro(envioLibro: string, firma: string): string {
  return [
    '<?xml version="1.0" encoding="ISO-8859-1"?>',
    '<LibroCompraVenta xmlns="http://www.sii.cl/SiiDte"' +
      ' xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"' +
      ' xsi:schemaLocation="http://www.sii.cl/SiiDte LibroCV_v10.xsd" version="1.0">',
    envioLibro,
    firma,
    '</LibroCompraVenta>',
  ].join(SALTO);
}

function caratula(c: CaratulaDelLibro): string {
  return [
    '<Caratula>',
    `<RutEmisorLibro>${c.rutEmisor}</RutEmisorLibro>`,
    `<RutEnvia>${c.rutEnvia}</RutEnvia>`,
    `<PeriodoTributario>${c.periodo}</PeriodoTributario>`,
    `<FchResol>${c.fechaResolucion}</FchResol>`,
    `<NroResol>${c.numeroResolucion}</NroResol>`,
    `<TipoOperacion>${c.operacion}</TipoOperacion>`,
    `<TipoLibro>${c.tipoLibro}</TipoLibro>`,
    `<TipoEnvio>${c.tipoEnvio}</TipoEnvio>`,
    '</Caratula>',
  ].join(SALTO);
}

function totalDelTipo(t: TotalDelTipo): string {
  const campos = [`<TpoDoc>${t.tipoDoc}</TpoDoc>`, `<TotDoc>${t.totalDocumentos}</TotDoc>`];
  if (t.totalAnulados) campos.push(`<TotAnulado>${t.totalAnulados}</TotAnulado>`);
  // ESTOS TRES VAN SIEMPRE, AUNQUE SEAN CERO. El esquema los declara
  // obligatorios, y omitirlos cuando no hubo monto es lo que rompe el libro de
  // un tipo de documento que no movió nada, como la nota de débito del set.
  campos.push(
    `<TotMntExe>${redondear(t.montoExento ?? 0)}</TotMntExe>`,
    `<TotMntNeto>${redondear(t.montoNeto ?? 0)}</TotMntNeto>`,
    `<TotMntIVA>${redondear(t.montoIva ?? 0)}</TotMntIVA>`,
  );
  // El de uso común va con su factor: sin el factor, el SII no sabe qué
  // proporción se está recuperando y el libro no cuadra.
  if (t.operacionesIvaUsoComun) {
    campos.push(`<TotOpIVAUsoComun>${t.operacionesIvaUsoComun}</TotOpIVAUsoComun>`);
  }
  if (t.ivaUsoComun) campos.push(`<TotIVAUsoComun>${redondear(t.ivaUsoComun)}</TotIVAUsoComun>`);
  if (t.factorProporcionalidad !== undefined) {
    campos.push(`<FctProp>${t.factorProporcionalidad}</FctProp>`);
  }
  if (t.ivaRetenidoTotal) campos.push(`<TotIVARetTotal>${redondear(t.ivaRetenidoTotal)}</TotIVARetTotal>`);
  campos.push(`<TotMntTotal>${redondear(t.montoTotal)}</TotMntTotal>`);
  return ['<TotalesPeriodo>', ...campos, '</TotalesPeriodo>'].join(SALTO);
}

function linea(l: LineaDelLibro): string {
  const campos = [`<TpoDoc>${l.tipoDoc}</TpoDoc>`];
  if (l.esFacturaDeCompra) campos.push('<IndFactCompra>1</IndFactCompra>');
  campos.push(`<NroDoc>${l.folio}</NroDoc>`);
  if (l.anulado) campos.push('<Anulado>A</Anulado>');
  if (l.sinCosto) campos.push('<IndSinCosto>1</IndSinCosto>');
  campos.push(
    `<FchDoc>${enFecha(l.fecha)}</FchDoc>`,
    `<RUTDoc>${l.rutContraparte}</RUTDoc>`,
    `<RznSoc>${escapar(recortar(l.razonSocialContraparte, 50))}</RznSoc>`,
  );
  if (l.montoExento) campos.push(`<MntExe>${redondear(l.montoExento)}</MntExe>`);
  if (l.montoNeto) campos.push(`<MntNeto>${redondear(l.montoNeto)}</MntNeto>`);
  if (l.montoIva) campos.push(`<MntIVA>${redondear(l.montoIva)}</MntIVA>`);
  if (l.ivaUsoComun) campos.push(`<IVAUsoComun>${redondear(l.ivaUsoComun)}</IVAUsoComun>`);
  if (l.ivaRetenidoTotal) campos.push(`<IVARetTotal>${redondear(l.ivaRetenidoTotal)}</IVARetTotal>`);
  campos.push(`<MntTotal>${redondear(l.montoTotal)}</MntTotal>`);
  return ['<Detalle>', ...campos, '</Detalle>'].join(SALTO);
}

/** Los montos del libro van enteros, igual que en el documento. */
function redondear(monto: number): number {
  return Math.round(monto);
}

function enFecha(fecha: Date): string {
  const mes = String(fecha.getMonth() + 1).padStart(2, '0');
  const dia = String(fecha.getDate()).padStart(2, '0');
  return `${fecha.getFullYear()}-${mes}-${dia}`;
}

function enFechaYHora(momento: Date): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return (
    `${momento.getFullYear()}-${p(momento.getMonth() + 1)}-${p(momento.getDate())}` +
    `T${p(momento.getHours())}:${p(momento.getMinutes())}:${p(momento.getSeconds())}`
  );
}

function escapar(texto: string): string {
  return texto.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function recortar(texto: string, largo: number): string {
  return texto.length <= largo ? texto : texto.slice(0, largo);
}
