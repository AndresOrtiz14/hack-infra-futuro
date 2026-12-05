import PDFDocument from 'pdfkit';
import { diaChileno } from '@shared/domain/dia-chileno';
import { piezasDelPapel, type PiezasDelPapel } from '@shared/domain/papel-tributario';
import {
  clp,
  LEYENDA_ACUSE_DE_RECIBO,
  rutConPuntos,
  type DatosComprobantePdf,
  type LineaComprobantePdf,
} from './comprobante-80mm.pdf';
import { renderizarTimbrePdf417 } from './timbre-pdf417.renderer';

/**
 * EL DOCUMENTO TRIBUTARIO EN HOJA CARTA, como lo imprime cualquier empresa
 * chilena en una láser (25-10-2026).
 *
 * POR QUÉ EXISTE: la guía de despacho salía en el mismo papel angosto de 80 mm
 * del mostrador, y ese papel acompaña a la mercadería en el camión, lo firma
 * quien la recibe y lo archiva un contador. Al lado de la guía de cualquier
 * proveedor "no se ve formal como documento". Este es el formato que el
 * comerciante reconoce: el recuadro con el RUT, el nombre del documento y el
 * folio arriba a la derecha, el cliente en su bloque, el detalle en una tabla,
 * el timbre abajo y el recuadro de recibí conforme para la firma.
 *
 * Solo blanco y negro y Helvetica, para que salga igual en cualquier impresora.
 * Mismo motor que el de 80 mm (pdfkit, sin Chromium), y por la misma razón: la
 * salida es determinística y una prueba puede leer su texto.
 *
 * ES GENÉRICO sobre `DatosComprobantePdf` para que sirva después a la factura
 * y sus notas, pero hoy solo lo usa la guía (DTE 52). Qué documento dice ser
 * lo decide `piezasDelPapel`, la misma regla del papel de 80 mm.
 *
 * Lo que este papel no hace: no arma ni toca el XML, ni la firma, ni el timbre.
 * El timbre es el `<TED>` que se firmó al emitir, dibujado tal cual.
 */

/** Hoja carta en puntos PDF: 8,5 x 11 pulgadas. */
const ANCHO_HOJA = 612;
const ALTO_HOJA = 792;
/** 14 mm de margen. */
const MARGEN = 40;
const ANCHO_UTIL = ANCHO_HOJA - MARGEN * 2;
const DERECHA = ANCHO_HOJA - MARGEN;
/** Lo último que se puede ocupar de la hoja: debajo va el número de página. */
const LIMITE = ALTO_HOJA - MARGEN - 14;

const ANCHO_RECUADRO = 200;

/**
 * El timbre en carta: más columnas que en la térmica para que salga ancho y
 * bajo, y dentro de esta caja sin deformarlo. Mínimo 5 x 2 cm, que es lo que
 * pide el SII; la caja da hasta 7,5 x 3,5 cm.
 */
const COLUMNAS_TIMBRE = 14;
const CAJA_TIMBRE = { ancho: 212, alto: 99 };
const MINIMO_TIMBRE = { ancho: 142, alto: 57 };

const ANCHO_RECIBI = 250;

const MESES = [
  'enero',
  'febrero',
  'marzo',
  'abril',
  'mayo',
  'junio',
  'julio',
  'agosto',
  'septiembre',
  'octubre',
  'noviembre',
  'diciembre',
];

/** Lo que la hoja carta lleva y el ticket no. Todo opcional. */
export interface DatosDocumentoCarta extends DatosComprobantePdf {
  /** Solo la guía: por qué se mueve la mercadería, ya en palabras. */
  motivoTraslado?: string | null;
  /** Solo la guía: a dónde va la mercadería, si el documento lo trae. */
  direccionEntrega?: string | null;
  /**
   * La resolución con que el SII autorizó al emisor a emitir electrónico. Va
   * bajo el timbre. `fecha` como la guarda el emisor (`AAAA-MM-DD`).
   */
  resolucionSii?: { numero: number; fecha: string } | null;
  /**
   * La unidad regional del SII del emisor ("S.I.I. · CONCEPCIÓN"), bajo el
   * recuadro. Hoy el emisor no la tiene cargada en ninguna parte, así que no
   * se imprime: inventarla sería peor que no ponerla.
   */
  unidadSii?: string | null;
}

/** "24 de octubre de 2026", el día en Chile y no el del servidor (que corre en UTC). */
function fechaEnPalabras(fecha: Date): string {
  const [aaaa, mm, dd] = diaChileno(fecha).split('-');
  return `${Number(dd)} de ${MESES[Number(mm) - 1]} de ${aaaa}`;
}

/** 12,5 y no 12,500: la hoja tiene ancho para no rellenar con ceros. */
function cantidad(valor: number): string {
  return Number.isInteger(valor)
    ? String(valor)
    : String(Math.round(valor * 1000) / 1000).replace('.', ',');
}

/** El precio unitario neto lleva decimales en la guía: se muestran hasta dos. */
function precio(valor: number): string {
  const redondeado = Math.round(valor * 100) / 100;
  if (Number.isInteger(redondeado)) return clp(redondeado);
  return `$${redondeado.toLocaleString('es-CL', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

/** El año de la resolución, de `AAAA-MM-DD` o de cualquier fecha que la traiga primero. */
function anioDe(fecha: string): string | null {
  const anio = /^(\d{4})/.exec(fecha.trim());
  return anio ? anio[1] : null;
}

/**
 * Si el documento va con precios. La guía de un traslado entre locales va sin
 * montos: no es una venta, y una tabla de ceros haría pensar que se regaló.
 */
export function vaValorizado(datos: DatosComprobantePdf): boolean {
  return datos.total > 0 || datos.lineas.some((l) => l.precioUnitario > 0 || l.total > 0);
}

async function pintarTimbre(ted: string): Promise<Buffer | null> {
  try {
    return await renderizarTimbrePdf417(ted, COLUMNAS_TIMBRE);
  } catch {
    // Mismo criterio que el ticket: sin timbre el papel sale igual, porque
    // imprimirlo es opcional desde 2026 y lo que hace al papel es el folio.
    return null;
  }
}

interface Columna {
  titulo: string;
  ancho: number;
  alinear: 'left' | 'center' | 'right';
  valor: (l: LineaComprobantePdf) => string;
}

function columnasDe(datos: DatosComprobantePdf, valorizado: boolean): Columna[] {
  const conDescuento = datos.lineas.some((l) => (l.descuento ?? 0) > 0);
  // La columna Unidad solo si algún renglón la trae: vacía en todas las filas
  // parece un formulario sin llenar (las guías de hoy no la traen).
  const conUnidad = datos.lineas.some((l) => (l.unidad ?? '').trim() !== '');
  const columnas: Columna[] = [
    { titulo: 'Cantidad', ancho: 58, alinear: 'right', valor: (l) => cantidad(l.cantidad) },
    ...(conUnidad
      ? [{ titulo: 'Unidad', ancho: 46, alinear: 'center' as const, valor: (l: LineaComprobantePdf) => (l.unidad ?? '').trim() }]
      : []),
    { titulo: 'Detalle', ancho: 0, alinear: 'left', valor: (l) => l.descripcion },
  ];
  if (valorizado) {
    columnas.push({
      titulo: 'Precio unitario',
      ancho: 82,
      alinear: 'right',
      valor: (l) => precio(l.precioUnitario),
    });
    if (conDescuento) {
      columnas.push({
        titulo: 'Descuento',
        ancho: 68,
        alinear: 'right',
        valor: (l) => ((l.descuento ?? 0) > 0 ? `-${clp(l.descuento ?? 0)}` : ''),
      });
    }
    columnas.push({ titulo: 'Total', ancho: 82, alinear: 'right', valor: (l) => clp(l.total) });
  }
  // El detalle se queda con lo que sobra.
  const fijo = columnas.reduce((suma, c) => suma + c.ancho, 0);
  const detalle = columnas.find((c) => c.titulo === 'Detalle') as Columna;
  detalle.ancho = ANCHO_UTIL - fijo;
  return columnas;
}

export async function generarDocumentoCarta(datos: DatosDocumentoCarta): Promise<Buffer> {
  // Se pinta antes de abrir el documento: dibujar es síncrono.
  const timbre = datos.timbreTed ? await pintarTimbre(datos.timbreTed) : null;
  const piezas: PiezasDelPapel = piezasDelPapel({
    tipoDocumento: datos.tipoDocumento,
    tipoDte: datos.tipoDte,
    folio: datos.folio,
    correlativo: datos.correlativo,
    hayTimbre: timbre !== null,
  });
  const valorizado = vaValorizado(datos);
  const columnas = columnasDe(datos, valorizado);

  // Márgenes en cero y cada posición a mano: pdfkit agrega hojas solo cuando
  // un texto pasa el margen, y acá las hojas las decide la tabla.
  const sinMargen = { top: 0, bottom: 0, left: 0, right: 0 };
  const doc = new PDFDocument({
    size: 'LETTER',
    margins: sinMargen,
    bufferPages: true,
    autoFirstPage: false,
  });
  const trozos: Buffer[] = [];
  const listo = new Promise<Buffer>((resolve, reject) => {
    doc.on('data', (t: Buffer) => trozos.push(t));
    doc.on('end', () => resolve(Buffer.concat(trozos)));
    doc.on('error', reject);
  });

  const fuente = (negrita: boolean, tamano: number) =>
    doc.font(negrita ? 'Helvetica-Bold' : 'Helvetica').fontSize(tamano);
  const alto = (texto: string, ancho: number) => doc.heightOfString(texto, { width: ancho });

  // ---- La cabecera: quién emite y el recuadro. Se repite en cada hoja, para
  // que una hoja suelta siga diciendo de qué documento es.
  const cabecera = (): number => {
    const xRecuadro = DERECHA - ANCHO_RECUADRO;
    const anchoTexto = ANCHO_RECUADRO - 20;
    const renglones: string[] = [];
    if (datos.emisor) renglones.push(`R.U.T.: ${rutConPuntos(datos.emisor.rut)}`);
    renglones.push(piezas.titulo);
    if (piezas.numero) renglones.push(piezas.numero);
    fuente(true, 12);
    const alturas = renglones.map((r) => alto(r, anchoTexto));
    const separacion = 5;
    const altoRecuadro =
      alturas.reduce((s, a) => s + a, 0) + separacion * (renglones.length - 1) + 24;
    doc.lineWidth(2).rect(xRecuadro, MARGEN, ANCHO_RECUADRO, altoRecuadro).stroke();
    let y = MARGEN + 12;
    renglones.forEach((r, i) => {
      doc.text(r, xRecuadro + 10, y, { width: anchoTexto, align: 'center' });
      y += alturas[i] + separacion;
    });
    let fondoDerecha = MARGEN + altoRecuadro;
    if (datos.unidadSii) {
      fuente(true, 9).text(`S.I.I. · ${datos.unidadSii}`, xRecuadro, fondoDerecha + 5, {
        width: ANCHO_RECUADRO,
        align: 'center',
      });
      fondoDerecha = doc.y;
    }

    // Quién emite, a la izquierda.
    const anchoIzq = xRecuadro - MARGEN - 16;
    const razonSocial = datos.emisor?.razonSocial ?? datos.negocio;
    fuente(true, 15).text(razonSocial, MARGEN, MARGEN, { width: anchoIzq });
    doc.y += 3;
    const renglon = (texto: string) =>
      fuente(false, 9).text(texto, MARGEN, doc.y, { width: anchoIzq });
    if (datos.negocio && datos.negocio !== razonSocial) renglon(datos.negocio);
    if (datos.emisor?.giro) renglon(datos.emisor.giro);
    const domicilio = [datos.emisor?.direccion ?? datos.direccionNegocio, datos.emisor?.comuna]
      .filter(Boolean)
      .join(', ');
    if (domicilio) renglon(domicilio);
    if (datos.telefonoNegocio) renglon(`Teléfono: ${datos.telefonoNegocio}`);

    return Math.max(doc.y, fondoDerecha) + 14;
  };

  // ---- A quién va y por qué. Dos columnas dentro de un recuadro fino.
  const bloqueReceptor = (yInicio: number): number => {
    const izq: Array<[string, string]> = [];
    const r = datos.receptor;
    if (r) {
      izq.push(['Señor(es):', r.razonSocial ?? '']);
      izq.push(['R.U.T.:', rutConPuntos(r.rut)]);
      if (r.giro) izq.push(['Giro:', r.giro]);
      if (r.direccion) izq.push(['Dirección:', r.direccion]);
      if (r.comuna) izq.push(['Comuna:', r.comuna]);
    }
    const der: Array<[string, string]> = [['Fecha de emisión:', fechaEnPalabras(datos.fecha)]];
    if (datos.motivoTraslado) der.push(['Motivo del traslado:', datos.motivoTraslado]);
    if (datos.direccionEntrega) der.push(['Dirección de entrega:', datos.direccionEntrega]);

    const relleno = 8;
    const anchoIzq = r ? 262 : 0;
    const xDer = MARGEN + relleno + (r ? anchoIzq + 12 : 0);
    const anchoDer = DERECHA - relleno - xDer;
    const columna = (
      filas: Array<[string, string]>,
      x: number,
      ancho: number,
      anchoEtiqueta: number,
    ): number => {
      let y = yInicio + relleno;
      for (const [etiqueta, valor] of filas) {
        fuente(true, 8.5);
        const hEtiqueta = alto(etiqueta, anchoEtiqueta);
        doc.text(etiqueta, x, y, { width: anchoEtiqueta });
        fuente(false, 8.5);
        const hValor = alto(valor || ' ', ancho - anchoEtiqueta);
        doc.text(valor || ' ', x + anchoEtiqueta, y, { width: ancho - anchoEtiqueta });
        y += Math.max(hEtiqueta, hValor) + 3;
      }
      return y;
    };
    const fondoIzq = r ? columna(izq, MARGEN + relleno, anchoIzq, 58) : yInicio;
    const fondoDer = columna(der, xDer, anchoDer, 104);
    const fondo = Math.max(fondoIzq, fondoDer) + relleno - 3;
    doc
      .lineWidth(0.75)
      .rect(MARGEN, yInicio, ANCHO_UTIL, fondo - yInicio)
      .stroke();
    return fondo + 10;
  };

  // ---- La tabla del detalle.
  const RELLENO_CELDA = 4;
  const altoFila = (l: LineaComprobantePdf): number => {
    fuente(false, 8.5);
    const alturas = columnas.map((c) => alto(c.valor(l) || ' ', c.ancho - RELLENO_CELDA * 2));
    return Math.max(...alturas) + RELLENO_CELDA * 2;
  };
  const fila = (y: number, textos: string[], altura: number, negrita: boolean) => {
    let x = MARGEN;
    doc.lineWidth(negrita ? 1 : 0.5);
    fuente(negrita, 8.5);
    columnas.forEach((c, i) => {
      doc.rect(x, y, c.ancho, altura).stroke();
      doc.text(textos[i] || '', x + RELLENO_CELDA, y + RELLENO_CELDA, {
        width: c.ancho - RELLENO_CELDA * 2,
        align: negrita && c.alinear === 'right' ? 'right' : negrita ? 'center' : c.alinear,
      });
      x += c.ancho;
    });
  };
  const cabeceraDeTabla = (y: number): number => {
    const titulos = columnas.map((c) => c.titulo);
    fuente(true, 8.5);
    const altura =
      Math.max(...columnas.map((c) => alto(c.titulo, c.ancho - RELLENO_CELDA * 2))) +
      RELLENO_CELDA * 2;
    fila(y, titulos, altura, true);
    return y + altura;
  };

  // ---- Los totales, a la derecha.
  const renglonesTotales: Array<[string, string, boolean]> = [];
  if (valorizado) {
    if (datos.neto > 0) renglonesTotales.push(['Neto', clp(datos.neto), false]);
    if (datos.exento > 0) renglonesTotales.push(['Exento', clp(datos.exento), false]);
    if ((datos.garantiaEnvases ?? 0) > 0) {
      renglonesTotales.push(['Garantía envases', clp(datos.garantiaEnvases ?? 0), false]);
    }
    if (datos.iva > 0) renglonesTotales.push(['IVA 19%', clp(datos.iva), false]);
    renglonesTotales.push(['Total', clp(datos.total), true]);
  }
  const ALTO_RENGLON_TOTAL = 16;
  const altoTotales =
    renglonesTotales.length > 0 ? renglonesTotales.length * ALTO_RENGLON_TOTAL + 10 : 0;
  const totales = (y: number) => {
    const ancho = 210;
    const x = DERECHA - ancho;
    doc.lineWidth(1).rect(x, y, ancho, altoTotales).stroke();
    let yy = y + 5;
    renglonesTotales.forEach(([etiqueta, monto, negrita], i) => {
      if (negrita && i > 0) {
        doc
          .lineWidth(0.75)
          .moveTo(x, yy)
          .lineTo(x + ancho, yy)
          .stroke();
      }
      fuente(negrita, negrita ? 10.5 : 9);
      doc.text(etiqueta, x + 10, yy + 3, { width: 100 });
      doc.text(monto, x + 100, yy + 3, { width: ancho - 110, align: 'right' });
      yy += ALTO_RENGLON_TOTAL;
    });
  };

  // ---- El pie: el timbre con sus leyendas a la izquierda y el recibí
  // conforme a la derecha.
  const medidaTimbre = (() => {
    if (timbre === null) return null;
    const imagen = (
      doc as unknown as { openImage(b: Buffer): { width: number; height: number } }
    ).openImage(timbre);
    const escala = Math.min(CAJA_TIMBRE.ancho / imagen.width, CAJA_TIMBRE.alto / imagen.height);
    let ancho = imagen.width * escala;
    let altoImg = imagen.height * escala;
    // Nunca más chico que 5 x 2 cm.
    const subir = Math.max(MINIMO_TIMBRE.ancho / ancho, MINIMO_TIMBRE.alto / altoImg, 1);
    ancho *= subir;
    altoImg *= subir;
    return { ancho, alto: altoImg };
  })();
  const leyendas: Array<[string, boolean]> = [];
  if (piezas.esRepresentacionImpresa) {
    leyendas.push(['Timbre Electrónico SII', true]);
    const anio = datos.resolucionSii ? anioDe(datos.resolucionSii.fecha) : null;
    if (datos.resolucionSii && anio)
      leyendas.push([`Res. N° ${datos.resolucionSii.numero} de ${anio}`, false]);
    if (piezas.conLeyendaSii) leyendas.push(['Verifique documento: www.sii.cl', false]);
  } else if (piezas.folioPendiente) {
    leyendas.push(['Comprobante de cortesía.', true]);
    leyendas.push(['El documento tributario es el que emite el SII.', false]);
  } else {
    leyendas.push(['COMPROBANTE INTERNO', true]);
    leyendas.push(['No válido como boleta ni factura.', false]);
  }
  const ALTO_LEYENDA = 11;
  const anchoTimbre = Math.max(medidaTimbre?.ancho ?? 0, CAJA_TIMBRE.ancho);
  const altoLadoTimbre =
    (medidaTimbre ? medidaTimbre.alto + 6 : 0) + leyendas.length * ALTO_LEYENDA;
  const camposRecibi = ['Nombre', 'R.U.T.', 'Fecha', 'Recinto', 'Firma'];
  const ESPACIO_CAMPO = 21;
  const altoLeyendaCedible = datos.cedible
    ? (fuente(false, 6.5), alto(LEYENDA_ACUSE_DE_RECIBO, ANCHO_RECIBI - 16) + 22)
    : 0;
  const altoRecibi = 24 + camposRecibi.length * ESPACIO_CAMPO + 6 + altoLeyendaCedible;
  const altoPie = Math.max(altoLadoTimbre, altoRecibi);

  const pie = (yPie: number) => {
    // El timbre arriba y las leyendas al fondo, así quedan en el mismo lugar
    // haya timbre o no.
    const xTimbre = MARGEN;
    const yLeyendas = yPie + altoPie - leyendas.length * ALTO_LEYENDA;
    if (timbre !== null && medidaTimbre) {
      const x = xTimbre + (anchoTimbre - medidaTimbre.ancho) / 2;
      doc.image(timbre, x, yLeyendas - 6 - medidaTimbre.alto, {
        width: medidaTimbre.ancho,
        height: medidaTimbre.alto,
      });
    }
    leyendas.forEach(([texto, negrita], i) => {
      fuente(negrita, 8).text(texto, xTimbre, yLeyendas + i * ALTO_LEYENDA, {
        width: anchoTimbre,
        align: 'center',
      });
    });

    const xRecibi = DERECHA - ANCHO_RECIBI;
    const yRecibi = yPie + altoPie - altoRecibi;
    doc.lineWidth(1).rect(xRecibi, yRecibi, ANCHO_RECIBI, altoRecibi).stroke();
    fuente(true, 9).text(
      datos.cedible ? 'ACUSE DE RECIBO' : 'Recibí conforme',
      xRecibi + 8,
      yRecibi + 8,
      {
        width: ANCHO_RECIBI - 16,
      },
    );
    let y = yRecibi + 24;
    for (const campo of camposRecibi) {
      y += ESPACIO_CAMPO - 6;
      fuente(false, 8.5).text(`${campo}:`, xRecibi + 8, y - 9, { width: 50 });
      doc
        .lineWidth(0.5)
        .moveTo(xRecibi + 58, y)
        .lineTo(xRecibi + ANCHO_RECIBI - 10, y)
        .stroke();
      y += 6;
    }
    if (datos.cedible) {
      fuente(false, 6.5).text(LEYENDA_ACUSE_DE_RECIBO, xRecibi + 8, y + 4, {
        width: ANCHO_RECIBI - 16,
      });
      fuente(true, 12).text('CEDIBLE', xRecibi + 8, doc.y + 2, {
        width: ANCHO_RECIBI - 16,
        align: 'center',
      });
    }
  };

  // ---- El armado.
  const hojaNueva = (): number => {
    doc.addPage({ size: 'LETTER', margins: sinMargen });
    return cabecera();
  };

  let y = hojaNueva();
  y = bloqueReceptor(y);
  const referencias = datos.referencias ?? [];
  if (referencias.length > 0) {
    const texto = `${referencias.length > 1 ? 'Referencias' : 'Referencia'}: ${referencias.join('; ')}`;
    fuente(false, 8.5).text(texto, MARGEN, y, { width: ANCHO_UTIL });
    y = doc.y + 8;
  }

  y = cabeceraDeTabla(y);
  for (const linea of datos.lineas) {
    const altura = altoFila(linea);
    if (y + altura > LIMITE) {
      y = cabeceraDeTabla(hojaNueva());
    }
    fila(
      y,
      columnas.map((c) => c.valor(linea)),
      altura,
      false,
    );
    y += altura;
  }

  // Los totales y el pie van juntos en la última hoja. Si no caben después de
  // la tabla, pasan a una hoja nueva con su cabecera.
  const espacioTotales = altoTotales > 0 ? altoTotales + 10 : 0;
  if (y + 10 + espacioTotales + 14 + altoPie > LIMITE) {
    y = hojaNueva();
  } else {
    y += 10;
  }
  if (altoTotales > 0) totales(y);
  pie(LIMITE - altoPie);

  // ---- El número de hoja, al final, cuando ya se sabe cuántas son.
  const { start, count } = doc.bufferedPageRange();
  for (let i = start; i < start + count; i++) {
    doc.switchToPage(i);
    fuente(false, 8).text(`Página ${i - start + 1} de ${count}`, MARGEN, ALTO_HOJA - MARGEN - 6, {
      width: ANCHO_UTIL,
      align: 'right',
      lineBreak: false,
    });
  }

  doc.end();
  return listo;
}
