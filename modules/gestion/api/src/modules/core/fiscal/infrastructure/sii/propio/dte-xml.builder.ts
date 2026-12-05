import { diaChileno, momentoChileno } from '../../../../../../shared/domain/dia-chileno';
import { DatosDteOrigen } from '../../../domain/datos-dte-origen';
import { TipoDte } from '../../../domain/value-objects/tipo-dte.vo';
import { conSeisDecimales } from '../../../domain/renglon-del-documento';
import { esGarantiaEnElDocumento, garantiaDeEnvases } from '../../../domain/garantia-de-envases';
import { comoLoAceptaElSii } from './texto-del-sii';

/**
 * EL DOCUMENTO, CON LOS NOMBRES QUE USA EL SII.
 *
 * Nuestro dominio y el proveedor hablan un idioma parecido pero no igual al del
 * SII: donde nosotros decimos `fechaEmision` y el proveedor pide `FechaEmision`,
 * el XML que llega al SII dice `FchEmis`. Lo mismo con `RUTEmisor`,
 * `RznSocEmisor`, `Acteco`, `DirOrigen`, `CmnaOrigen`, `MntNeto`, `MntTotal`.
 * Esa traducción es la que hace este archivo, y es la que hasta ahora nos hacía
 * el proveedor.
 *
 * LA FORMA NO SE ADIVINÓ DEL INSTRUCTIVO: se leyó de un documento real generado
 * por el proveedor el 13-08-2026, que es un documento que el SII acepta. Por eso
 * hay cosas acá que parecen arbitrarias y no lo son:
 *
 *  - Los saltos de línea son `\r\n` entre TODAS las etiquetas. No es estética:
 *    la firma del documento se calcula sobre estos bytes exactos, así que la
 *    separación es parte del contenido.
 *  - El `<Documento>` lleva un atributo `ID`, y la firma después apunta a él con
 *    `Reference URI="#ese-id"`. Si no calzan, el SII rechaza.
 *  - La declaración del XML dice `iso-8859-1`, no UTF-8.
 *
 * ESTE ARCHIVO NO FIRMA NADA. Arma el `<Documento>`, que es justamente lo que
 * después se firma. Separarlo así permite compararlo contra el del proveedor
 * antes de meterse con la firma, que es la otra pieza difícil.
 */

export interface PartesDelDocumento {
  datos: DatosDteOrigen;
  tipoDte: TipoDte;
  folio: number;
  /** El `<TED>` ya armado y firmado con la llave del CAF. */
  timbre: string;
  /**
   * El identificador al que va a apuntar la firma. Va como parámetro y no se
   * genera acá para que los tests y la comparación puedan fijarlo: si cambiara
   * en cada llamada, dos documentos iguales nunca se podrían comparar.
   */
  id: string;
  /** El momento que va en `<TmstFirma>`. Mismo motivo que el `id`. */
  momentoDeFirma: Date;
}

/** Lo que el SII llama "indicador de servicio", y en boleta siempre es 3. */
const INDICADOR_SERVICIO_BOLETA = 3;

/** El único valor de `IndMntNeto`: "líneas de detalle en montos netos". */
const LINEAS_EN_MONTOS_NETOS = 2;

const SALTO = '\r\n';

export function construirDocumento(partes: PartesDelDocumento): string {
  const { datos, tipoDte, folio, timbre, id, momentoDeFirma } = partes;

  const bloques = [
    `<Documento ID="${id}">`,
    '<Encabezado>',
    identificacion(tipoDte, folio, datos),
    emisor(datos, tipoDte),
    receptor(datos, tipoDte),
    ...transporte(datos),
    totales(datos, tipoDte),
    '</Encabezado>',
    ...datos.detalles.map((item, indice) => detalle(item, indice, tipoDte)),
    ...(datos.descuentosGlobales ?? []).map(descuentoGlobal),
    ...referenciasDe(datos).map((ref, indice) => referencia(ref, tipoDte, indice)),
    timbre,
    `<TmstFirma>${enFechaYHora(momentoDeFirma)}</TmstFirma>`,
    '</Documento>',
  ];

  return bloques.join(SALTO);
}

/** El documento completo, listo para firmar o ya firmado. */
export function envolverEnDte(documento: string, firma: string | null): string {
  const cuerpo = firma === null ? documento : `${documento}${SALTO}${firma}`;
  return `<?xml version="1.0" encoding="iso-8859-1"?>${SALTO}<DTE version="1.0">${SALTO}${cuerpo}${SALTO}</DTE>`;
}

function identificacion(tipoDte: TipoDte, folio: number, datos: DatosDteOrigen): string {
  const campos = [
    `<TipoDTE>${tipoDte.codigo}</TipoDTE>`,
    `<Folio>${folio}</Folio>`,
    `<FchEmis>${enFecha(datos.fechaEmision)}</FchEmis>`,
  ];
  // Van acá y no más abajo: el esquema los pone entre la fecha y el indicador
  // de servicio, y el orden de `IdDoc` no se negocia.
  if (datos.tipoDespacho !== undefined) {
    campos.push(`<TipoDespacho>${datos.tipoDespacho}</TipoDespacho>`);
  }
  if (datos.indicadorTraslado !== undefined) {
    campos.push(`<IndTraslado>${datos.indicadorTraslado}</IndTraslado>`);
  }
  if (tipoDte.esBoleta()) {
    campos.push(`<IndServicio>${INDICADOR_SERVICIO_BOLETA}</IndServicio>`);
    // AVISARLE AL SII QUE LAS LÍNEAS VAN SIN IVA, cuando van sin IVA.
    //
    // En boleta el SII suma los montos de las líneas y los contrasta contra el
    // total. Sin este indicador da por hecho que las líneas ya traen el IVA
    // adentro, no le cuadra, y devuelve el reparo 260. Con él sabe que la suma
    // de las líneas es el neto y no reclama.
    //
    // No va en la boleta exenta: ahí no hay IVA que declarar y el formato del
    // SII dice explícitamente que el indicador no aplica.
    if (!datos.lineasConIva && tipoDte.codigo !== TipoDte.BOLETA_EXENTA.codigo) {
      campos.push(`<IndMntNeto>${LINEAS_EN_MONTOS_NETOS}</IndMntNeto>`);
    }
  } else if (datos.formaPago !== undefined) {
    campos.push(`<FmaPago>${datos.formaPago}</FmaPago>`);
  }
  return ['<IdDoc>', ...campos, '</IdDoc>'].join(SALTO);
}

function emisor(datos: DatosDteOrigen, tipoDte: TipoDte): string {
  const e = datos.emisor;
  // LOS LARGOS SON LOS DEL ESQUEMA DEL SII, y pasarse no da un aviso: da un
  // rechazo del sobre entero con un `LSX-00222` que no dice qué campo fue. El
  // giro oficial de varias actividades económicas pasa de 80 por sí solo (el
  // 620200 tiene 84), así que esto muerde al primer comerciante con giro largo.
  const campos = [
    `<RUTEmisor>${escapar(e.rut)}</RUTEmisor>`,
    // NO SE LLAMA IGUAL EN LOS DOS. En boleta el elemento es `RznSocEmisor` y en
    // factura es `RznSoc`, a secas. Es la misma razón social y son dos nombres,
    // y con el equivocado el SII rechaza TODAS las facturas.
    tipoDte.esBoleta()
      ? `<RznSocEmisor>${escapar(recortar(e.razonSocial, 100))}</RznSocEmisor>`
      : `<RznSoc>${escapar(recortar(e.razonSocial, 100))}</RznSoc>`,
    // Otro nombre que cambia: `GiroEmisor` en boleta, `GiroEmis` en factura.
    tipoDte.esBoleta()
      ? `<GiroEmisor>${escapar(recortar(e.giro, 80))}</GiroEmisor>`
      : `<GiroEmis>${escapar(recortar(e.giro, 80))}</GiroEmis>`,
    // LA BOLETA NO LLEVA LA ACTIVIDAD ECONÓMICA. Su formato declara el emisor
    // con RUT, razón social, giro, sucursal, dirección, comuna y ciudad, y
    // `Acteco` no está en esa lista. En factura sí va, y puede ir repetida:
    // el SII acepta la etiqueta varias veces, no una lista separada por comas.
    ...(tipoDte.esBoleta() ? [] : e.actividadEconomica.map((codigo) => `<Acteco>${codigo}</Acteco>`)),
  ];
  // Solo cuando el local tiene código declarado ante el SII. Mandarlo vacío
  // sería declarar una sucursal que no existe.
  if (e.codigoSucursalSii) {
    campos.push(`<CdgSIISucur>${escapar(e.codigoSucursalSii)}</CdgSIISucur>`);
  }
  campos.push(
    `<DirOrigen>${escapar(recortar(e.direccionOrigen, 70))}</DirOrigen>`,
    `<CmnaOrigen>${escapar(recortar(e.comunaOrigen, 20))}</CmnaOrigen>`,
  );
  return ['<Emisor>', ...campos, '</Emisor>'].join(SALTO);
}

function receptor(datos: DatosDteOrigen, tipoDte: TipoDte): string {
  const r = datos.receptor;
  // LOS LARGOS DEL RECEPTOR NO SON LOS DEL EMISOR, y el del giro es la mitad:
  // 40 contra 80. Un cliente con giro largo rompe la factura sin que el
  // mensaje del SII diga cuál fue el campo.
  const campos = [
    `<RUTRecep>${escapar(r.rut)}</RUTRecep>`,
    `<RznSocRecep>${escapar(recortar(r.razonSocial ?? 'Consumidor Final', 100))}</RznSocRecep>`,
  ];
  // LA BOLETA NO LLEVA EL GIRO DEL CLIENTE (29-11-2026). Su formato declara al
  // receptor sin `GiroRecep`, y un cliente de fiado con giro cargado hacía que
  // el SII botara el sobre entero, con las otras boletas que iban adentro.
  if (r.giro && !tipoDte.esBoleta()) campos.push(`<GiroRecep>${escapar(recortar(r.giro, 40))}</GiroRecep>`);
  if (r.direccion) campos.push(`<DirRecep>${escapar(recortar(r.direccion, 70))}</DirRecep>`);
  if (r.comuna) campos.push(`<CmnaRecep>${escapar(recortar(r.comuna, 20))}</CmnaRecep>`);
  return ['<Receptor>', ...campos, '</Receptor>'].join(SALTO);
}

/**
 * A DÓNDE VA LA MERCADERÍA (ver `transporte`, arriba). Y los totales:
 *
 * Los montos van SIEMPRE enteros. El SII no acepta decimales en pesos, y un
 * `8399.6` colado acá hace que rechace el documento entero.
 */
function transporte(datos: DatosDteOrigen): string[] {
  // Solo en la guía de despacho y solo si se sabe. Va entre el receptor y los
  // totales, que es donde la pone el esquema; 70 la dirección y 20 la comuna.
  const t = datos.transporte;
  if (!t || (!t.direccionDestino && !t.comunaDestino)) return [];
  const campos: string[] = [];
  if (t.direccionDestino) campos.push(`<DirDest>${escapar(recortar(t.direccionDestino, 70))}</DirDest>`);
  if (t.comunaDestino) campos.push(`<CmnaDest>${escapar(recortar(t.comunaDestino, 20))}</CmnaDest>`);
  return [['<Transporte>', ...campos, '</Transporte>'].join(SALTO)];
}

function totales(datos: DatosDteOrigen, tipoDte: TipoDte): string {
  const t = datos.totales;
  // EL ORDEN ES EL DEL ESQUEMA, NO EL QUE PAREZCA LÓGICO: MntNeto, MntExe,
  // TasaIVA, IVA, MntTotal. Lo declara `DTE_v10.xsd` y el SII lo hace cumplir.
  // Solo se nota en un documento que tenga afecto Y exento a la vez, que es lo
  // raro: en todo lo demás va uno solo de los dos y cualquier orden pasa.
  const campos: string[] = [];
  // LA GARANTÍA DE LOS ENVASES VA APARTE en la factura y sus notas: sale del
  // exento y va en `GrntDep`, justo antes del total (ver `garantia-de-envases`).
  const garantia = garantiaDeEnvases(datos, tipoDte);
  const exento = Math.round(t.exento) - garantia;
  if (t.neto > 0) campos.push(`<MntNeto>${Math.round(t.neto)}</MntNeto>`);
  if (exento > 0) campos.push(`<MntExe>${exento}</MntExe>`);
  if (t.neto > 0) {
    // LA BOLETA NO LLEVA `TasaIVA`. No es que sea opcional: no existe en su
    // formato, y mandarlo hace que el SII rechace el sobre entero con un
    // "extra data at end of complex element" que no dice qué sobra.
    if (!tipoDte.esBoleta()) campos.push('<TasaIVA>19</TasaIVA>');
    // LA BOLETA DE $1 A $3 (29-11-2026): el IVA redondea a 0, y en el formato
    // de boleta el IVA es un entero positivo, así que `<IVA>0</IVA>` botaba el
    // sobre entero. El campo es opcional: sin él, el IVA es cero, y el neto
    // sigue sumando el total. La factura sí acepta el cero.
    const iva = Math.round(t.iva);
    if (iva > 0 || !tipoDte.esBoleta()) campos.push(`<IVA>${iva}</IVA>`);
  }
  if (garantia > 0) campos.push(`<GrntDep>${garantia}</GrntDep>`);
  campos.push(`<MntTotal>${Math.round(t.total)}</MntTotal>`);
  return ['<Totales>', ...campos, '</Totales>'].join(SALTO);
}

function detalle(item: DatosDteOrigen['detalles'][number], indice: number, tipoDte: TipoDte): string {
  const campos = [`<NroLinDet>${indice + 1}</NroLinDet>`];
  // 3 es "garantía de depósito por envases" (Formato DTE v2.2, campo 5 del
  // detalle). La boleta no lo tiene: ahí el casco va como no afecto, con el 1.
  if (esGarantiaEnElDocumento(item, tipoDte)) campos.push('<IndExe>3</IndExe>');
  else if (item.exenta) campos.push('<IndExe>1</IndExe>');
  campos.push(
    `<NmbItem>${escapar(recortar(item.nombre, 80))}</NmbItem>`,
    `<QtyItem>${item.cantidad}</QtyItem>`,
  );
  // Solo si hay unidad que declarar. El esquema del SII no acepta la etiqueta
  // vacía, y la mayoría de las ventas de mostrador no tienen unidad: se venden
  // cosas, no kilos.
  if (item.unidadMedida) {
    campos.push(`<UnmdItem>${escapar(recortar(item.unidadMedida, 4))}</UnmdItem>`);
  }
  // EL PRECIO EN CERO SE OMITE, no se escribe como 0. El esquema exige un
  // mínimo de 0.000001 y el campo es opcional, así que la forma de decir "sin
  // precio" es no decirlo. Pasa en las notas que solo corrigen un texto: llevan
  // su línea para explicar qué se corrige, y ningún monto.
  //
  // CON SUS DECIMALES, hasta 6 (24-10-2026): el neto de un precio con IVA casi
  // nunca es entero, y redondearlo al peso hacía que el precio por la cantidad
  // no diera el monto de la línea. Los montos sí van siempre enteros.
  const precio = conSeisDecimales(item.precioUnitario);
  if (precio > 0) {
    campos.push(`<PrcItem>${precio}</PrcItem>`);
  }
  // ENTRE EL PRECIO Y EL MONTO, en ese orden, que es el del esquema. El monto
  // de la línea ya viene con el descuento aplicado; el descuento se declara
  // igual porque el SII lo recalcula y compara.
  if (item.descuentoPct !== undefined) {
    campos.push(`<DescuentoPct>${item.descuentoPct}</DescuentoPct>`);
  }
  if (item.descuentoMonto !== undefined) {
    campos.push(`<DescuentoMonto>${Math.round(item.descuentoMonto)}</DescuentoMonto>`);
  }
  campos.push(`<MontoItem>${Math.round(item.monto)}</MontoItem>`);
  return ['<Detalle>', ...campos, '</Detalle>'].join(SALTO);
}

/**
 * A QUÉ DOCUMENTO SE REFIERE ESTE.
 *
 * Va DESPUÉS del detalle y ANTES del timbre: el esquema del SII fija ese orden
 * y no lo perdona.
 *
 * Sirve para dos cosas que no se parecen en nada:
 *
 *  - **Una nota de crédito o débito**, que sin este bloque no dice a qué
 *    factura corrige y el SII la rechaza. `TpoDocRef` lleva el código del
 *    documento corregido (33, 39...) y `CodRef` el motivo: 1 anula, 2 corrige
 *    texto, 3 corrige montos.
 *  - **El set de pruebas de la certificación**, donde cada boleta declara qué
 *    caso está respondiendo con `CodRef=SET` y `RazonRef=CASO-1`. El set lo
 *    pide explícito, así que no es opcional: sin esto el SII no sabe qué caso
 *    está mirando.
 *
 * LA BOLETA Y LA FACTURA NO LLEVAN LOS MISMOS CAMPOS ACÁ, y es de las
 * diferencias que no se ven hasta que el SII rechaza:
 *
 *  - `FchRef` NO existe en boleta. Mandarlo sobra y tumba el sobre entero.
 *  - `CodRef` en factura es un número chico y cerrado; en boleta el SII lo
 *    declara alfanumérico de hasta 18, "establecido por la Empresa". Por eso
 *    ahí cabe `SET`, tal como lo escribe el archivo del set.
 *  - `FolioRef` solo es obligatorio si se informa `TpoDocRef`, así que cuando
 *    no se referencia un documento de verdad, los dos se omiten juntos.
 *
 * Fuente: "Formato Boletas Electrónicas de Ventas y Servicios", sección E.
 */
/** Las que haya: la lista si vino, y si no la única, y si no ninguna. */
function referenciasDe(datos: DatosDteOrigen): NonNullable<DatosDteOrigen['referencia']>[] {
  if (datos.referencias && datos.referencias.length > 0) return datos.referencias;
  return datos.referencia ? [datos.referencia] : [];
}

function referencia(
  ref: NonNullable<DatosDteOrigen['referencia']>,
  tipoDte: TipoDte,
  indice: number,
): string {
  // NUMERADAS DESDE 1 Y EN ORDEN. El SII las lee por este número, no por
  // posición, y dos con el mismo número es un documento inválido.
  const campos = [`<NroLinRef>${indice + 1}</NroLinRef>`];
  // LA NOTA QUE VIENE DE UNA VENTA trae en `tipoDocumento` la palabra de
  // ventas ('boleta', 'factura'), que el SII no entiende. El código y el folio
  // de verdad los resuelve `EmitirDteParaVentaUseCase` leyendo el documento
  // original (`tipoDteReferencia`, `folioReferencia`): cuando están, mandan.
  // El set de certificación no los trae y sigue por el camino de siempre.
  if (ref.tipoDteReferencia) {
    campos.push(`<TpoDocRef>${ref.tipoDteReferencia}</TpoDocRef>`);
    campos.push(`<FolioRef>${ref.folioReferencia ?? ref.numero}</FolioRef>`);
  } else if (ref.tipoDocumento) {
    campos.push(`<TpoDocRef>${escapar(recortar(ref.tipoDocumento, 3))}</TpoDocRef>`);
    campos.push(`<FolioRef>${ref.numero}</FolioRef>`);
  }
  if (!tipoDte.esBoleta()) campos.push(`<FchRef>${enFecha(ref.fecha)}</FchRef>`);
  if (ref.codigoTexto) {
    campos.push(`<CodRef>${escapar(recortar(ref.codigoTexto, 18))}</CodRef>`);
  } else if (ref.codigoReferencia > 0) {
    campos.push(`<CodRef>${ref.codigoReferencia}</CodRef>`);
  }
  if (ref.motivo) campos.push(`<RazonRef>${escapar(recortar(ref.motivo, 90))}</RazonRef>`);
  return ['<Referencia>', ...campos, '</Referencia>'].join(SALTO);
}

/**
 * UN DESCUENTO SOBRE TODO EL DOCUMENTO.
 *
 * Va DESPUÉS del detalle y ANTES de la referencia: el esquema fija ese orden.
 *
 * Se declara aparte y no repartido entre las líneas porque repartirlo obliga a
 * redondear cada una, y ahí la suma deja de cuadrar contra el total. Es la
 * misma razón por la que la boleta declara `IndMntNeto` en vez de convertir
 * sus líneas a bruto.
 */
function descuentoGlobal(
  dr: NonNullable<DatosDteOrigen['descuentosGlobales']>[number],
  indice: number,
): string {
  const campos = [
    `<NroLinDR>${indice + 1}</NroLinDR>`,
    `<TpoMov>${dr.tipo}</TpoMov>`,
  ];
  if (dr.glosa) campos.push(`<GlosaDR>${escapar(recortar(dr.glosa, 45))}</GlosaDR>`);
  campos.push(`<TpoValor>${dr.tipoValor}</TpoValor>`, `<ValorDR>${dr.valor}</ValorDR>`);
  // Solo cuando golpea a los exentos, que es el caso raro. Ausente significa
  // que va sobre los afectos.
  if (dr.sobreExentos) campos.push('<IndExeDR>1</IndExeDR>');
  return ['<DscRcgGlobal>', ...campos, '</DscRcgGlobal>'].join(SALTO);
}

/**
 * EN HORA DE CHILE, NO EN LA DEL SERVIDOR (F2.1 del 01-12). Producción corre en
 * UTC: una venta de las 23:30 del 1 de diciembre salía con `FchEmis` del 2, y
 * la boleta de las 22:00 del 31 de diciembre caía en el año siguiente. Es el
 * mismo día chileno que usan el resumen diario y las consultas
 * (`AT TIME ZONE 'America/Santiago'`).
 */
function enFecha(fecha: Date): string {
  return diaChileno(fecha);
}

/** `AAAA-MM-DDTHH:MM:SS` en hora de Chile, sin zona ni Z: así lo pide el SII. */
function enFechaYHora(momento: Date): string {
  return momentoChileno(momento);
}

/** Todo texto pasa por acá: primero a lo que acepta el SII (ver `texto-del-sii`), después se escapa. */
function escapar(texto: string): string {
  return comoLoAceptaElSii(texto).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/** Se limpia ANTES de medir: "…" pasa a tres puntos y el texto se alarga. */
function recortar(texto: string, largo: number): string {
  const limpio = comoLoAceptaElSii(texto);
  return limpio.length <= largo ? limpio : limpio.slice(0, largo);
}
