import { inflateSync } from 'node:zlib';
import { generarDocumentoCarta, type DatosDocumentoCarta } from './documento-carta.pdf';

/**
 * El texto de CADA HOJA, en orden. Mismo método que la prueba del papel de
 * 80 mm (inflar los streams y juntar lo que se dibuja con `TJ`), pero hoja por
 * hoja: pdfkit escribe un stream de contenido por hoja, y lo que hay que
 * afirmar es que la segunda repite la cabecera. Los streams que no son texto
 * (la imagen del timbre) no traen `TJ` y se descartan.
 */
function textoPorHoja(pdf: Buffer): string[] {
  const hojas: string[] = [];
  const marcaInicio = Buffer.from('stream');
  const marcaFin = Buffer.from('endstream');
  let desde = 0;
  for (;;) {
    const inicio = pdf.indexOf(marcaInicio, desde);
    if (inicio === -1) break;
    const fin = pdf.indexOf(marcaFin, inicio);
    if (fin === -1) break;
    let datos = inicio + marcaInicio.length;
    if (pdf[datos] === 0x0d) datos++;
    if (pdf[datos] === 0x0a) datos++;
    desde = fin + marcaFin.length;
    let contenido: string;
    try {
      contenido = inflateSync(pdf.subarray(datos, fin)).toString('latin1');
    } catch {
      continue;
    }
    const renglones = [...contenido.matchAll(/\[([^\]]*)\]\s*TJ/g)].map((m) =>
      [...m[1].matchAll(/<([0-9a-fA-F]*)>/g)]
        .map((h) => Buffer.from(h[1], 'hex').toString('latin1'))
        .join(''),
    );
    // El título del recuadro se parte en dos renglones: se junta con un espacio.
    if (renglones.length > 0) hojas.push(renglones.join('\n').replace(/[ \n]+/g, ' '));
  }
  return hojas;
}

const texto = (pdf: Buffer) => textoPorHoja(pdf).join(' ');

/** Un `<TED>` cualquiera: lo que se prueba es que se dibuja, no que valide. */
const TED =
  '<TED version="1.0"><DD><RE>76111111-6</RE><TD>52</TD><F>1234</F><FE>2026-10-24</FE>' +
  '<RR>76543210-3</RR><RSR>Minimarket El Prueba SpA</RSR><MNT>10500</MNT><IT1>PAN</IT1>' +
  '<TSTED>2026-10-24T10:00:00</TSTED></DD><FRMT algoritmo="SHA1withRSA">' +
  'x'.repeat(172) +
  '</FRMT></TED>';

const guia: DatosDocumentoCarta = {
  negocio: 'Botillería La Vista SpA',
  emisor: {
    razonSocial: 'Botillería La Vista SpA',
    rut: '76111111-6',
    giro: 'Venta al por menor de bebidas',
    direccion: 'Av. Pedro de Valdivia 1250',
    comuna: 'Concepción',
  },
  tipoDocumento: 'factura',
  tipoDte: 52,
  correlativo: null,
  folio: 1234,
  fecha: new Date(2026, 9, 24, 10, 30),
  lineas: [
    { descripcion: 'Pan amasado', cantidad: 30, unidad: 'UN', precioUnitario: 294.12, total: 8824 },
    {
      descripcion: 'Hallulla',
      cantidad: 12.5,
      unidad: 'KG',
      precioUnitario: 1672.27,
      total: 20903,
    },
    { descripcion: 'Huevos', cantidad: 2, unidad: 'UN', precioUnitario: 3000, total: 6000 },
  ],
  neto: 29727,
  exento: 6000,
  iva: 5648,
  total: 41375,
  timbreTed: TED,
  receptor: {
    rut: '76543210-3',
    razonSocial: 'Minimarket El Prueba SpA',
    giro: 'Venta al por menor en almacenes',
    direccion: 'Los Carrera 845',
    comuna: 'Talcahuano',
  },
  referencias: [],
  motivoTraslado: 'Operación constituye venta',
  direccionEntrega: 'Los Carrera 845, Talcahuano',
  resolucionSii: { numero: 80, fecha: '2014-08-22' },
};

/** La guía de un traslado entre locales: sin precios ni montos. */
const sinValorizar = (renglones: number): DatosDocumentoCarta => ({
  ...guia,
  lineas: Array.from({ length: renglones }, (_, i) => ({
    descripcion: `Producto ${i + 1}`,
    cantidad: i + 1,
    unidad: 'UN',
    precioUnitario: 0,
    total: 0,
  })),
  neto: 0,
  exento: 0,
  iva: 0,
  total: 0,
  motivoTraslado: 'Traslado interno entre locales, no constituye venta',
});

describe('El documento tributario en hoja carta', () => {
  it('es una hoja carta, no la tira de 80 mm', async () => {
    const pdf = await generarDocumentoCarta(guia);

    expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
    expect(pdf.toString('latin1')).toMatch(/\/MediaBox \[0 0 612 792\]/);
  });

  it('lleva el recuadro con el RUT con puntos, el nombre del SII y el folio', async () => {
    const t = texto(await generarDocumentoCarta(guia));

    expect(t).toContain('R.U.T.: 76.111.111-6 GUÍA DE DESPACHO ELECTRÓNICA N° 1234');
  });

  it('arriba a la izquierda va el emisor', async () => {
    const t = texto(await generarDocumentoCarta(guia));

    expect(t).toContain('Botillería La Vista SpA');
    expect(t).toContain('Venta al por menor de bebidas');
    expect(t).toContain('Av. Pedro de Valdivia 1250, Concepción');
  });

  it('dice a quién va, cuándo, por qué se mueve la mercadería y a dónde', async () => {
    const t = texto(await generarDocumentoCarta(guia));

    expect(t).toContain('Señor(es): Minimarket El Prueba SpA');
    expect(t).toContain('R.U.T.: 76.543.210-3');
    expect(t).toContain('Giro: Venta al por menor en almacenes');
    expect(t).toContain('Dirección: Los Carrera 845');
    expect(t).toContain('Comuna: Talcahuano');
    expect(t).toContain('Fecha de emisión: 24 de octubre de 2026');
    expect(t).toContain('Motivo del traslado: Operación constituye venta');
    expect(t).toContain('Dirección de entrega: Los Carrera 845, Talcahuano');
  });

  it('el pie lleva las leyendas del timbre y el recibí conforme', async () => {
    const t = texto(await generarDocumentoCarta(guia));

    expect(t).toContain(
      'Timbre Electrónico SII Res. N° 80 de 2014 Verifique documento: www.sii.cl',
    );
    expect(t).toContain('Recibí conforme Nombre: R.U.T.: Fecha: Recinto: Firma:');
  });

  it('dibuja el timbre de al menos 5 x 2 cm', async () => {
    const pdf = await generarDocumentoCarta(guia);
    const contenido = textoCrudo(pdf);
    // pdfkit pone la imagen con `ancho 0 0 -alto x y cm` antes de `/I1 Do`.
    const imagen = /([\d.]+) 0 0 (-?[\d.]+) [\d.-]+ [\d.-]+ cm\s*\/I\d+ Do/.exec(contenido);

    expect(imagen).not.toBeNull();
    const [ancho, alto] = [Number(imagen?.[1]), Math.abs(Number(imagen?.[2]))];
    // 5 cm y 2 cm en puntos.
    expect(ancho).toBeGreaterThanOrEqual(141.7);
    expect(alto).toBeGreaterThanOrEqual(56.6);
  });

  it('sin timbre deja igual las leyendas, porque lo que hace al papel es el folio', async () => {
    const pdf = await generarDocumentoCarta({ ...guia, timbreTed: null });

    expect(texto(pdf)).toContain(
      'Timbre Electrónico SII Res. N° 80 de 2014 Verifique documento: www.sii.cl',
    );
    expect(textoCrudo(pdf)).not.toMatch(/\/I\d+ Do/);
  });

  it('la unidad del SII va bajo el recuadro solo si el emisor la tiene', async () => {
    expect(texto(await generarDocumentoCarta(guia))).not.toContain('S.I.I.');
    expect(texto(await generarDocumentoCarta({ ...guia, unidadSii: 'CONCEPCIÓN' }))).toContain(
      'S.I.I. · CONCEPCIÓN',
    );
  });

  it('la guía valorizada lleva precios, totales y los mismos números del documento', async () => {
    const t = texto(await generarDocumentoCarta(guia));

    expect(t).toContain('Cantidad Unidad Detalle Precio unitario Total');
    expect(t).toContain('30 UN Pan amasado $294,12 $8.824');
    expect(t).toContain('12,5 KG Hallulla $1.672,27 $20.903');
    expect(t).toContain('Neto $29.727 Exento $6.000 IVA 19% $5.648 Total $41.375');
    // Ninguna línea tiene descuento: la columna no aparece.
    expect(t).not.toContain('Descuento');
  });

  it('la columna del descuento aparece cuando alguna línea lo tiene', async () => {
    const conDescuento = {
      ...guia,
      lineas: [{ ...guia.lineas[0], descuento: 500 }, ...guia.lineas.slice(1)],
    };
    const t = texto(await generarDocumentoCarta(conDescuento));

    expect(t).toContain('Precio unitario Descuento Total');
    expect(t).toContain('-$500');
  });

  it('sin unidad en ningún renglón, la columna Unidad no aparece', async () => {
    const sinUnidad = { ...guia, lineas: guia.lineas.map((l) => ({ ...l, unidad: null })) };
    const t = texto(await generarDocumentoCarta(sinUnidad));

    expect(t).not.toContain('Unidad');
    expect(t).toContain('Cantidad Detalle');
  });

  it('sin valorizar va solo cantidad, unidad y detalle, y ningún monto', async () => {
    const t = texto(await generarDocumentoCarta(sinValorizar(3)));

    expect(t).toContain('Cantidad Unidad Detalle 1 UN Producto 1 2 UN Producto 2 3 UN Producto 3');
    expect(t).not.toContain('$');
    expect(t).not.toContain('Precio unitario');
    expect(t).not.toContain('Neto');
    expect(t).not.toContain('IVA');
    expect(t).not.toMatch(/\bTotal\b/);
    expect(t).toContain('Motivo del traslado: Traslado interno entre locales, no constituye venta');
  });

  it('la tabla larga pasa a otra hoja, que repite la cabecera y se numera', async () => {
    const hojas = textoPorHoja(await generarDocumentoCarta(sinValorizar(30)));

    expect(hojas).toHaveLength(2);
    for (const hoja of hojas) {
      expect(hoja).toContain('R.U.T.: 76.111.111-6 GUÍA DE DESPACHO ELECTRÓNICA N° 1234');
      expect(hoja).toContain('Cantidad Unidad Detalle');
    }
    expect(hojas[0]).toContain('Página 1 de 2');
    expect(hojas[1]).toContain('Página 2 de 2');
    // Todos los renglones, cada uno una vez, y el pie solo en la última.
    const todo = hojas.join(' ');
    for (let i = 1; i <= 30; i++) expect(todo.split(`Producto ${i} `).length - 1).toBe(1);
    expect(hojas[0]).not.toContain('Recibí conforme');
    expect(hojas[1]).toContain('Recibí conforme');
  });

  it('la referencia a otro documento va antes de la tabla', async () => {
    const t = texto(
      await generarDocumentoCarta({
        ...guia,
        referencias: ['Orden de compra N° 88 del 20/10/2026'],
      }),
    );

    expect(t).toContain('Referencia: Orden de compra N° 88 del 20/10/2026 Cantidad Unidad Detalle');
  });
});

describe('la guía en hoja carta con el servidor en UTC (hallazgo F5.3 del ciclo fiscal)', () => {
  /** Un servidor en UTC, como producción, sin importar dónde corre el test. */
  beforeEach(() => {
    const pares = [
      ['getFullYear', 'getUTCFullYear'],
      ['getMonth', 'getUTCMonth'],
      ['getDate', 'getUTCDate'],
      ['getHours', 'getUTCHours'],
      ['getMinutes', 'getUTCMinutes'],
    ] as const;
    for (const [local, utc] of pares) {
      jest.spyOn(Date.prototype, local).mockImplementation(function (this: Date) {
        return this[utc]();
      });
    }
  });
  afterEach(() => jest.restoreAllMocks());

  it('la guía de las 22:30 del 01-12 en Chile dice 1 de diciembre', async () => {
    const t = texto(await generarDocumentoCarta({ ...guia, fecha: new Date('2026-12-02T01:30:00.000Z') }));

    expect(t).toContain('Fecha de emisión: 1 de diciembre de 2026');
  });
});

/** Los operadores de dibujo tal cual, para mirar dónde y de qué tamaño va la imagen. */
function textoCrudo(pdf: Buffer): string {
  const salida: string[] = [];
  let desde = 0;
  for (;;) {
    const inicio = pdf.indexOf('stream', desde);
    if (inicio === -1) break;
    const fin = pdf.indexOf('endstream', inicio);
    if (fin === -1) break;
    let datos = inicio + 'stream'.length;
    if (pdf[datos] === 0x0d) datos++;
    if (pdf[datos] === 0x0a) datos++;
    try {
      salida.push(inflateSync(pdf.subarray(datos, fin)).toString('latin1'));
    } catch {
      // No es un stream comprimido.
    }
    desde = fin + 'endstream'.length;
  }
  return salida.join('\n');
}
