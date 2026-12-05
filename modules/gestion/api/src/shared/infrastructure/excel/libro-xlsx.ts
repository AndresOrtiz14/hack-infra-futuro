import { deflateRawSync } from 'node:zlib';

/*
 * UN LIBRO DE EXCEL (.xlsx) CON GRÁFICOS DE VERDAD (19-10-2026, copiado del restaurant).
 *
 * Un .xlsx es un zip de archivos XML (Office Open XML). Se escribe a mano, sin
 * librería: las que hay o no hacen gráficos (ExcelJS, SheetJS gratis) o traen
 * una cola de dependencias. Acá cada gráfico es un gráfico nativo de Excel que
 * apunta a las celdas de su hoja: si el dueño cambia un número, el gráfico
 * cambia. LibreOffice, Numbers y Google Sheets lo abren igual.
 *
 * No sabe de ventas: recibe hojas con celdas y gráficos, y devuelve el archivo.
 */

export type EstiloDeCelda = 'titulo' | 'subtitulo' | 'encabezado' | 'pesos' | 'pesosNegrita' | 'porcentaje' | 'entero' | 'negrita' | 'gris';

export type Celda = string | number | null | { valor: string | number | null; estilo?: EstiloDeCelda };

/** Columna (0 = A) y filas (1 = la primera) de un rango de la misma hoja. */
export interface Rango {
  columna: number;
  desde: number;
  hasta: number;
}

export interface Grafico {
  tipo: 'columnas' | 'barras' | 'linea' | 'torta';
  titulo: string;
  categorias: Rango;
  series: Array<{ nombre: string; valores: Rango; color?: string }>;
  /** Dónde va: la celda de arriba a la izquierda (0 = A, 0 = fila 1) y cuántas columnas y filas ocupa. */
  ancla: { columna: number; fila: number; columnas: number; filas: number };
  /** El formato de los números del eje y las etiquetas: pesos o enteros. */
  formato?: 'pesos' | 'entero';
}

export interface Hoja {
  /** Hasta 31 letras, sin : \ / ? * [ ] (lo exige Excel). */
  nombre: string;
  /** Ancho de cada columna, en caracteres. */
  anchos?: number[];
  filas: Celda[][];
  graficos?: Grafico[];
  /** Cuántas filas de arriba quedan fijas al bajar (el encabezado de la tabla). */
  filasFijas?: number;
}

export interface Libro {
  hojas: Hoja[];
  autor?: string;
}

const COLORES = ['1A2231', '0070F3', '15803D', 'B45309', '7C3AED', 'DC2626', '0891B2', '556075'];

/** El archivo .xlsx, listo para mandar. */
export function libroXlsx(libro: Libro, ahora: Date = new Date()): Buffer {
  const hojas = libro.hojas.map((h, i) => ({ ...h, nombre: nombreDeHoja(h.nombre, i) }));
  const archivos: Array<{ ruta: string; contenido: string }> = [];
  let numeroDeGrafico = 0;
  const graficosPorHoja = hojas.map((h) =>
    (h.graficos ?? []).map((g) => {
      numeroDeGrafico += 1;
      return { grafico: g, numero: numeroDeGrafico };
    }),
  );

  archivos.push({ ruta: '[Content_Types].xml', contenido: tiposDeContenido(hojas.length, graficosPorHoja) });
  archivos.push({
    ruta: '_rels/.rels',
    contenido: rels([
      ['rId1', 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument', 'xl/workbook.xml'],
      ['rId2', 'http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties', 'docProps/core.xml'],
      ['rId3', 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties', 'docProps/app.xml'],
    ]),
  });
  archivos.push({ ruta: 'docProps/core.xml', contenido: propiedades(libro.autor ?? 'HiGestio', ahora) });
  archivos.push({
    ruta: 'docProps/app.xml',
    contenido: `${XML}<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties"><Application>HiGestio</Application></Properties>`,
  });
  archivos.push({ ruta: 'xl/workbook.xml', contenido: libroXml(hojas.map((h) => h.nombre)) });
  archivos.push({
    ruta: 'xl/_rels/workbook.xml.rels',
    contenido: rels([
      ...hojas.map((_, i): [string, string, string] => [`rId${i + 1}`, 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet', `worksheets/sheet${i + 1}.xml`]),
      [`rId${hojas.length + 1}`, 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles', 'styles.xml'],
    ]),
  });
  archivos.push({ ruta: 'xl/styles.xml', contenido: ESTILOS });

  hojas.forEach((hoja, i) => {
    const graficos = graficosPorHoja[i];
    archivos.push({ ruta: `xl/worksheets/sheet${i + 1}.xml`, contenido: hojaXml(hoja, graficos.length > 0) });
    if (graficos.length === 0) return;
    archivos.push({
      ruta: `xl/worksheets/_rels/sheet${i + 1}.xml.rels`,
      contenido: rels([['rId1', 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/drawing', `../drawings/drawing${i + 1}.xml`]]),
    });
    archivos.push({ ruta: `xl/drawings/drawing${i + 1}.xml`, contenido: dibujoXml(graficos.map((g) => g.grafico)) });
    archivos.push({
      ruta: `xl/drawings/_rels/drawing${i + 1}.xml.rels`,
      contenido: rels(graficos.map((g, k): [string, string, string] => [`rId${k + 1}`, 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/chart', `../charts/chart${g.numero}.xml`])),
    });
    for (const g of graficos) archivos.push({ ruta: `xl/charts/chart${g.numero}.xml`, contenido: graficoXml(g.grafico, hoja) });
  });

  return zip(archivos.map((a) => ({ ruta: a.ruta, datos: Buffer.from(a.contenido, 'utf8') })), ahora);
}

// ---------------------------------------------------------------------------- partes del libro

const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';

/**
 * Además de escapar, saca los caracteres de control que XML 1.0 no admite: uno
 * solo en la descripción de un gasto dejaba la hoja entera con XML inválido y
 * Excel no abría el archivo.
 */
function esc(texto: string): string {
  return texto
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function nombreDeHoja(nombre: string, i: number): string {
  const limpio = nombre.replace(/[:\\/?*[\]]/g, ' ').trim().slice(0, 31);
  return limpio || `Hoja ${i + 1}`;
}

function rels(lista: Array<[string, string, string]>): string {
  return `${XML}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${lista
    .map(([id, tipo, destino]) => `<Relationship Id="${id}" Type="${tipo}" Target="${destino}"/>`)
    .join('')}</Relationships>`;
}

function tiposDeContenido(hojas: number, graficosPorHoja: Array<Array<{ numero: number }>>): string {
  const partes = [
    '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>',
    '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>',
    '<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>',
    '<Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/>',
  ];
  for (let i = 1; i <= hojas; i++) {
    partes.push(`<Override PartName="/xl/worksheets/sheet${i}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`);
    if (graficosPorHoja[i - 1].length > 0) {
      partes.push(`<Override PartName="/xl/drawings/drawing${i}.xml" ContentType="application/vnd.openxmlformats-officedocument.drawing+xml"/>`);
    }
  }
  for (const g of graficosPorHoja.flat()) {
    partes.push(`<Override PartName="/xl/charts/chart${g.numero}.xml" ContentType="application/vnd.openxmlformats-officedocument.drawingml.chart+xml"/>`);
  }
  return `${XML}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>${partes.join('')}</Types>`;
}

function propiedades(autor: string, ahora: Date): string {
  const fecha = ahora.toISOString().replace(/\.\d{3}Z$/, 'Z');
  return `${XML}<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:creator>${esc(autor)}</dc:creator><dcterms:created xsi:type="dcterms:W3CDTF">${fecha}</dcterms:created><dcterms:modified xsi:type="dcterms:W3CDTF">${fecha}</dcterms:modified></cp:coreProperties>`;
}

function libroXml(nombres: string[]): string {
  return `${XML}<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><bookViews><workbookView/></bookViews><sheets>${nombres
    .map((n, i) => `<sheet name="${esc(n)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`)
    .join('')}</sheets></workbook>`;
}

/*
 * Los estilos, en el orden de `cellXfs` (el índice es el `s` de cada celda):
 * 0 normal · 1 título · 2 subtítulo gris · 3 encabezado · 4 pesos · 5 pesos en
 * negrita · 6 porcentaje (el número es el %) · 7 entero · 8 negrita · 9 gris.
 */
const ESTILO: Record<EstiloDeCelda, number> = { titulo: 1, subtitulo: 2, encabezado: 3, pesos: 4, pesosNegrita: 5, porcentaje: 6, entero: 7, negrita: 8, gris: 9 };
const ESTILOS = `${XML}<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<numFmts count="2"><numFmt numFmtId="164" formatCode="&quot;$&quot;#,##0"/><numFmt numFmtId="165" formatCode="0&quot;%&quot;"/></numFmts>
<fonts count="5"><font><sz val="11"/><color rgb="FF1A2231"/><name val="Calibri"/><family val="2"/></font><font><b/><sz val="16"/><color rgb="FF1A2231"/><name val="Calibri"/><family val="2"/></font><font><sz val="11"/><color rgb="FF556075"/><name val="Calibri"/><family val="2"/></font><font><b/><sz val="11"/><color rgb="FF1A2231"/><name val="Calibri"/><family val="2"/></font><font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/><family val="2"/></font></fonts>
<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF1A2231"/><bgColor indexed="64"/></patternFill></fill></fills>
<borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border><border><left/><right/><top/><bottom style="thin"><color rgb="FFDCDCD6"/></bottom><diagonal/></border></borders>
<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
<cellXfs count="10"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/><xf numFmtId="0" fontId="2" fillId="0" borderId="0" xfId="0" applyFont="1"/><xf numFmtId="0" fontId="4" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/><xf numFmtId="164" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1"/><xf numFmtId="164" fontId="3" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyBorder="1"/><xf numFmtId="165" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1"/><xf numFmtId="3" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1"/><xf numFmtId="0" fontId="3" fillId="0" borderId="1" xfId="0" applyFont="1" applyBorder="1"/><xf numFmtId="0" fontId="2" fillId="0" borderId="1" xfId="0" applyFont="1" applyBorder="1"/></cellXfs>
<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>
</styleSheet>`;

/** "A", "B", ..., "Z", "AA". */
export function letra(columna: number): string {
  let n = columna + 1;
  let texto = '';
  while (n > 0) {
    const resto = (n - 1) % 26;
    texto = String.fromCharCode(65 + resto) + texto;
    n = Math.floor((n - 1) / 26);
  }
  return texto;
}

function hojaXml(hoja: Hoja, conDibujo: boolean): string {
  const filas = hoja.filas
    .map((fila, f) => {
      const celdas = fila
        .map((celda, c) => {
          if (celda === null || celda === undefined) return '';
          const { valor, estilo } = typeof celda === 'object' ? celda : { valor: celda, estilo: undefined };
          if (valor === null || valor === undefined) return estilo ? `<c r="${letra(c)}${f + 1}" s="${ESTILO[estilo]}"/>` : '';
          const s = estilo ? ` s="${ESTILO[estilo]}"` : '';
          if (typeof valor === 'number') return Number.isFinite(valor) ? `<c r="${letra(c)}${f + 1}"${s}><v>${valor}</v></c>` : '';
          return `<c r="${letra(c)}${f + 1}"${s} t="inlineStr"><is><t xml:space="preserve">${esc(valor)}</t></is></c>`;
        })
        .join('');
      return `<row r="${f + 1}">${celdas}</row>`;
    })
    .join('');
  const fijas = hoja.filasFijas ?? 0;
  const vista =
    fijas > 0
      ? `<sheetView workbookViewId="0" showGridLines="0"><pane ySplit="${fijas}" topLeftCell="A${fijas + 1}" activePane="bottomLeft" state="frozen"/></sheetView>`
      : '<sheetView workbookViewId="0" showGridLines="0"/>';
  const columnas = (hoja.anchos ?? []).map((ancho, i) => `<col min="${i + 1}" max="${i + 1}" width="${ancho}" customWidth="1"/>`).join('');
  return `${XML}<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheetViews>${vista}</sheetViews><sheetFormatPr defaultRowHeight="16"/>${columnas ? `<cols>${columnas}</cols>` : ''}<sheetData>${filas}</sheetData><pageMargins left="0.7" right="0.7" top="0.75" bottom="0.75" header="0.3" footer="0.3"/>${conDibujo ? '<drawing r:id="rId1"/>' : ''}</worksheet>`;
}

function dibujoXml(graficos: Grafico[]): string {
  const anclas = graficos
    .map((g, i) => {
      const { columna, fila, columnas, filas } = g.ancla;
      return `<xdr:twoCellAnchor editAs="oneCell"><xdr:from><xdr:col>${columna}</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>${fila}</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:from><xdr:to><xdr:col>${columna + columnas}</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>${fila + filas}</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:to><xdr:graphicFrame macro=""><xdr:nvGraphicFramePr><xdr:cNvPr id="${i + 2}" name="${esc(g.titulo)}"/><xdr:cNvGraphicFramePr/></xdr:nvGraphicFramePr><xdr:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/></xdr:xfrm><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/chart"><c:chart xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" r:id="rId${i + 1}"/></a:graphicData></a:graphic></xdr:graphicFrame><xdr:clientData/></xdr:twoCellAnchor>`;
    })
    .join('');
  return `${XML}<xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">${anclas}</xdr:wsDr>`;
}

/** La referencia de un rango para el gráfico: 'Por día'!$A$5:$A$11. */
function referencia(hoja: string, r: Rango): string {
  return `'${hoja.replace(/'/g, "''")}'!$${letra(r.columna)}$${r.desde}:$${letra(r.columna)}$${r.hasta}`;
}

/** Lo que dicen las celdas del rango (el gráfico guarda una copia, y con ella se dibuja antes de recalcular). */
function valoresDe(hoja: Hoja, r: Rango): Array<string | number | null> {
  const valores: Array<string | number | null> = [];
  for (let f = r.desde; f <= r.hasta; f++) {
    const celda = hoja.filas[f - 1]?.[r.columna] ?? null;
    valores.push(celda !== null && typeof celda === 'object' ? celda.valor : celda);
  }
  return valores;
}

function graficoXml(g: Grafico, hoja: Hoja): string {
  const formato = g.formato === 'entero' ? '#,##0' : '"$"#,##0';
  const categorias = valoresDe(hoja, g.categorias);
  const cat = `<c:cat><c:strRef><c:f>${esc(referencia(hoja.nombre, g.categorias))}</c:f><c:strCache><c:ptCount val="${categorias.length}"/>${categorias
    .map((v, i) => `<c:pt idx="${i}"><c:v>${esc(String(v ?? ''))}</c:v></c:pt>`)
    .join('')}</c:strCache></c:strRef></c:cat>`;
  const series = g.series
    .map((s, i) => {
      const valores = valoresDe(hoja, s.valores);
      const color = s.color ?? COLORES[i % COLORES.length];
      const val = `<c:val><c:numRef><c:f>${esc(referencia(hoja.nombre, s.valores))}</c:f><c:numCache><c:formatCode>${esc(formato)}</c:formatCode><c:ptCount val="${valores.length}"/>${valores
        .map((v, k) => (typeof v === 'number' ? `<c:pt idx="${k}"><c:v>${v}</c:v></c:pt>` : ''))
        .join('')}</c:numCache></c:numRef></c:val>`;
      const tx = `<c:tx><c:v>${esc(s.nombre)}</c:v></c:tx>`;
      if (g.tipo === 'torta') {
        const porciones = categorias
          .map((_, k) => `<c:dPt><c:idx val="${k}"/><c:bubble3D val="0"/><c:spPr><a:solidFill><a:srgbClr val="${COLORES[k % COLORES.length]}"/></a:solidFill></c:spPr></c:dPt>`)
          .join('');
        const etiquetas =
          '<c:dLbls><c:spPr><a:noFill/><a:ln><a:noFill/></a:ln></c:spPr><c:txPr><a:bodyPr/><a:lstStyle/><a:p><a:pPr><a:defRPr sz="1000" b="1"><a:solidFill><a:srgbClr val="FFFFFF"/></a:solidFill></a:defRPr></a:pPr><a:endParaRPr lang="es-CL"/></a:p></c:txPr><c:showLegendKey val="0"/><c:showVal val="0"/><c:showCatName val="0"/><c:showSerName val="0"/><c:showPercent val="1"/><c:showBubbleSize val="0"/><c:showLeaderLines val="0"/></c:dLbls>';
        return `<c:ser><c:idx val="${i}"/><c:order val="${i}"/>${tx}${porciones}${etiquetas}${cat}${val}</c:ser>`;
      }
      if (g.tipo === 'linea') {
        return `<c:ser><c:idx val="${i}"/><c:order val="${i}"/>${tx}<c:spPr><a:ln w="28575" cap="rnd"><a:solidFill><a:srgbClr val="${color}"/></a:solidFill></a:ln></c:spPr><c:marker><c:symbol val="circle"/><c:size val="5"/><c:spPr><a:solidFill><a:srgbClr val="${color}"/></a:solidFill></c:spPr></c:marker>${cat}${val}<c:smooth val="0"/></c:ser>`;
      }
      return `<c:ser><c:idx val="${i}"/><c:order val="${i}"/>${tx}<c:spPr><a:solidFill><a:srgbClr val="${color}"/></a:solidFill></c:spPr><c:invertIfNegative val="0"/>${cat}${val}</c:ser>`;
    })
    .join('');

  const titulo = `<c:title><c:tx><c:rich><a:bodyPr/><a:lstStyle/><a:p><a:pPr><a:defRPr sz="1300" b="1"/></a:pPr><a:r><a:rPr lang="es-CL" sz="1300" b="1"/><a:t>${esc(g.titulo)}</a:t></a:r></a:p></c:rich></c:tx><c:overlay val="0"/></c:title><c:autoTitleDeleted val="0"/>`;
  const leyenda = g.tipo === 'torta' || g.series.length > 1 ? `<c:legend><c:legendPos val="${g.tipo === 'torta' ? 'r' : 'b'}"/><c:overlay val="0"/></c:legend>` : '';
  const ejes = (horizontal: boolean) =>
    `<c:catAx><c:axId val="1001"/><c:scaling><c:orientation val="${horizontal ? 'maxMin' : 'minMax'}"/></c:scaling><c:delete val="0"/><c:axPos val="${horizontal ? 'l' : 'b'}"/><c:numFmt formatCode="General" sourceLinked="0"/><c:majorTickMark val="none"/><c:minorTickMark val="none"/><c:tickLblPos val="nextTo"/><c:crossAx val="1002"/><c:crosses val="autoZero"/><c:auto val="1"/><c:lblAlgn val="ctr"/><c:lblOffset val="100"/><c:noMultiLvlLbl val="0"/></c:catAx>` +
    `<c:valAx><c:axId val="1002"/><c:scaling><c:orientation val="minMax"/></c:scaling><c:delete val="0"/><c:axPos val="${horizontal ? 'b' : 'l'}"/><c:majorGridlines><c:spPr><a:ln w="6350"><a:solidFill><a:srgbClr val="E5E5E0"/></a:solidFill></a:ln></c:spPr></c:majorGridlines><c:numFmt formatCode="${esc(formato)}" sourceLinked="0"/><c:majorTickMark val="none"/><c:minorTickMark val="none"/><c:tickLblPos val="nextTo"/><c:crossAx val="1001"/><c:crosses val="${horizontal ? 'max' : 'autoZero'}"/><c:crossBetween val="between"/></c:valAx>`;

  let cuerpo: string;
  if (g.tipo === 'torta') {
    cuerpo = `<c:pieChart><c:varyColors val="1"/>${series}<c:firstSliceAng val="0"/></c:pieChart>`;
  } else if (g.tipo === 'linea') {
    cuerpo = `<c:lineChart><c:grouping val="standard"/><c:varyColors val="0"/>${series}<c:marker val="1"/><c:axId val="1001"/><c:axId val="1002"/></c:lineChart>${ejes(false)}`;
  } else {
    const horizontal = g.tipo === 'barras';
    cuerpo = `<c:barChart><c:barDir val="${horizontal ? 'bar' : 'col'}"/><c:grouping val="clustered"/><c:varyColors val="0"/>${series}<c:gapWidth val="60"/><c:axId val="1001"/><c:axId val="1002"/></c:barChart>${ejes(horizontal)}`;
  }
  return `${XML}<c:chartSpace xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><c:roundedCorners val="0"/><c:chart>${titulo}<c:plotArea><c:layout/>${cuerpo}</c:plotArea>${leyenda}<c:plotVisOnly val="1"/><c:dispBlanksAs val="gap"/></c:chart><c:spPr><a:solidFill><a:srgbClr val="FFFFFF"/></a:solidFill><a:ln><a:noFill/></a:ln></c:spPr><c:txPr><a:bodyPr/><a:lstStyle/><a:p><a:pPr><a:defRPr sz="1000"><a:solidFill><a:srgbClr val="556075"/></a:solidFill></a:defRPr></a:pPr><a:endParaRPr lang="es-CL"/></a:p></c:txPr></c:chartSpace>`;
}

// ---------------------------------------------------------------------------- el zip

const TABLA_CRC = (() => {
  const tabla = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    tabla[n] = c >>> 0;
  }
  return tabla;
})();

function crc32(datos: Buffer): number {
  let crc = 0xffffffff;
  for (const byte of datos) crc = TABLA_CRC[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

/** Un zip con sus archivos comprimidos (deflate), como lo pide el formato. */
function zip(archivos: Array<{ ruta: string; datos: Buffer }>, ahora: Date): Buffer {
  const hora = ((ahora.getHours() << 11) | (ahora.getMinutes() << 5) | Math.floor(ahora.getSeconds() / 2)) & 0xffff;
  const fecha = (((ahora.getFullYear() - 1980) << 9) | ((ahora.getMonth() + 1) << 5) | ahora.getDate()) & 0xffff;
  const locales: Buffer[] = [];
  const centrales: Buffer[] = [];
  let desplazamiento = 0;
  for (const archivo of archivos) {
    const nombre = Buffer.from(archivo.ruta, 'utf8');
    const comprimido = deflateRawSync(archivo.datos);
    const crc = crc32(archivo.datos);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6);
    local.writeUInt16LE(8, 8);
    local.writeUInt16LE(hora, 10);
    local.writeUInt16LE(fecha, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(comprimido.length, 18);
    local.writeUInt32LE(archivo.datos.length, 22);
    local.writeUInt16LE(nombre.length, 26);
    local.writeUInt16LE(0, 28);
    locales.push(local, nombre, comprimido);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0x0800, 8);
    central.writeUInt16LE(8, 10);
    central.writeUInt16LE(hora, 12);
    central.writeUInt16LE(fecha, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(comprimido.length, 20);
    central.writeUInt32LE(archivo.datos.length, 24);
    central.writeUInt16LE(nombre.length, 28);
    central.writeUInt32LE(desplazamiento, 42);
    centrales.push(central, nombre);
    desplazamiento += 30 + nombre.length + comprimido.length;
  }
  const directorio = Buffer.concat(centrales);
  const fin = Buffer.alloc(22);
  fin.writeUInt32LE(0x06054b50, 0);
  fin.writeUInt16LE(archivos.length, 8);
  fin.writeUInt16LE(archivos.length, 10);
  fin.writeUInt32LE(directorio.length, 12);
  fin.writeUInt32LE(desplazamiento, 16);
  return Buffer.concat([...locales, directorio, fin]);
}
