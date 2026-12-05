import { inflateSync } from 'node:zlib';
import { generarComprobante80mm, type DatosComprobantePdf } from './comprobante-80mm.pdf';

/**
 * El PDF se afirma por su TEXTO, no por sus bytes: pdfkit no promete una salida
 * binaria estable entre versiones, pero sí que lo que se escribió esté ahí.
 *
 * pdfkit comprime los streams de contenido con FlateDecode, así que hay que
 * inflarlos antes de poder leer los operadores de texto. Es todo lo que hace
 * `textoDelPdf`: infla cada stream y junta lo que se dibuja con `Tj`.
 */
function textoDelPdf(pdf: Buffer): string {
  const salida: string[] = [];
  // Los streams van entre `stream\n` y `endstream`, en bytes crudos.
  const marcaInicio = Buffer.from('stream');
  const marcaFin = Buffer.from('endstream');
  let desde = 0;
  for (;;) {
    const inicio = pdf.indexOf(marcaInicio, desde);
    if (inicio === -1) break;
    const fin = pdf.indexOf(marcaFin, inicio);
    if (fin === -1) break;
    // Saltea 'stream' y el salto de línea que lo sigue (\n o \r\n).
    let datos = inicio + marcaInicio.length;
    if (pdf[datos] === 0x0d) datos++;
    if (pdf[datos] === 0x0a) datos++;
    try {
      salida.push(inflateSync(pdf.subarray(datos, fin)).toString('latin1'));
    } catch {
      // No todos los streams son texto comprimido (fuentes, por ejemplo).
    }
    desde = fin + marcaFin.length;
  }

  const contenido = salida.join('\n');
  // pdfkit escribe cada renglón como un array TJ con kerning intercalado y el
  // texto en hexadecimal: `[<54> 60 <6573746f> 0] TJ`. Se junta el hex de cada
  // array y se decodifica como latin1 (WinAnsi), que es donde vive el `°`.
  const renglones = [...contenido.matchAll(/\[([^\]]*)\]\s*TJ/g)].map((m) =>
    [...m[1].matchAll(/<([0-9a-fA-F]*)>/g)]
      .map((h) => Buffer.from(h[1], 'hex').toString('latin1'))
      .join(''),
  );
  return renglones.join('\n');
}

const base: DatosComprobantePdf = {
  negocio: 'Botillería La Esquina',
  emisor: {
    razonSocial: 'Comercial La Esquina SpA',
    rut: '76123456-0',
    giro: 'Venta al por menor',
    direccion: 'Av. Siempre Viva 742',
    comuna: 'Concepción',
  },
  tipoDocumento: 'ticket',
  correlativo: 42,
  folio: null,
  fecha: new Date('2026-07-29T15:30:00'),
  lineas: [
    { descripcion: 'Cerveza Cristal 1L', cantidad: 2, unidad: 'un', precioUnitario: 2490, total: 4980 },
  ],
  neto: 4185,
  exento: 0,
  iva: 795,
  total: 4980,
  medioPago: 'efectivo',
};

describe('generarComprobante80mm', () => {
  it('devuelve un PDF válido', async () => {
    const pdf = await generarComprobante80mm(base);

    expect(pdf.length).toBeGreaterThan(500);
    expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
  });

  it('imprime el negocio, el emisor y el detalle de la compra', async () => {
    const texto = textoDelPdf(await generarComprobante80mm(base));

    expect(texto).toContain('Botillería La Esquina');
    // Con puntos, como se lee en Chile: se guarda sin ellos, pero el papel no es el XML.
    expect(texto).toContain('RUT 76.123.456-0');
    expect(texto).toContain('Cerveza Cristal 1L');
    expect(texto).toContain('$4.980');
    expect(texto).toContain('Efectivo');
  });

  it('el comprobante interno se identifica como tal y avisa que no es boleta', async () => {
    const texto = textoDelPdf(await generarComprobante80mm(base));

    // Cada tipo numera por su cuenta, así que existe también una boleta N° 42:
    // lo que las distingue es el título, que va pegado al número.
    expect(texto).toContain('COMPROBANTE INTERNO N° 42');
    expect(texto).toContain('No válido como boleta ni factura.');
    // Nunca la palabra BOLETA como título del documento.
    expect(texto).not.toContain('BOLETA N°');
  });

  /**
   * Es la regla que más importa del archivo: un papel que dice "BOLETA N° 42"
   * con el correlativo interno pasa por documento tributario con un número que
   * el SII no conoce.
   */
  it('una boleta sin folio NO muestra el correlativo como si fuera el folio', async () => {
    const texto = textoDelPdf(
      await generarComprobante80mm({ ...base, tipoDocumento: 'boleta', folio: null, correlativo: 42 }),
    );

    expect(texto).toContain('BOLETA');
    expect(texto).not.toContain('BOLETA N° 42');
    expect(texto).toContain('Folio del SII pendiente');
    expect(texto).toContain('referencia interna N° 42');
  });

  it('el mismo número se lee distinto según el tipo de documento', async () => {
    const interno = textoDelPdf(await generarComprobante80mm({ ...base, correlativo: 7 }));
    const boleta = textoDelPdf(
      await generarComprobante80mm({ ...base, tipoDocumento: 'boleta', folio: 7 }),
    );

    expect(interno).toContain('COMPROBANTE INTERNO N° 7');
    expect(boleta).toContain('N° 7');
    expect(boleta).not.toContain('COMPROBANTE INTERNO');
  });

  it('con folio del SII sí lo muestra, y deja de hablar de folio pendiente', async () => {
    const texto = textoDelPdf(
      await generarComprobante80mm({ ...base, tipoDocumento: 'boleta', folio: 1007 }),
    );

    // El título completo y no solo el número: con estos datos (sin código del
    // SII) el papel se cae al tipo comercial, y si alguien rompe el paso del
    // código hasta el papel, TODOS los documentos volverían a titularse así.
    expect(texto).toContain('BOLETA N° 1007');
    expect(texto).not.toContain('Folio del SII pendiente');
    // Un documento tributario nunca dice "no válido como boleta".
    expect(texto).not.toContain('No válido como boleta');
  });

  /**
   * EL PAPEL QUE EL COMERCIANTE MANDA POR WHATSAPP.
   *
   * Dos cosas que el SII exige y que este PDF se equivocaba, mientras el ticket
   * del navegador ya las hacía bien: el nombre del documento va EN PALABRAS
   * ("BOLETA ELECTRÓNICA", no "BOLETA"), y un documento con folio ya es la
   * representación impresa del DTE, así que no puede seguir declarándose
   * comprobante de cortesía y mandar al comprador a buscar otro papel.
   */
  describe('el nombre del documento, como lo exige el SII', () => {
    const aceptada = { ...base, tipoDocumento: 'boleta', tipoDte: 39, folio: 1007 };

    it('UNA BOLETA ACEPTADA SE TITULA "BOLETA ELECTRÓNICA" y no se declara de cortesía', async () => {
      const texto = textoDelPdf(await generarComprobante80mm(aceptada));

      expect(texto).toContain('BOLETA ELECTRÓNICA N° 1007');
      expect(texto).not.toContain('Comprobante de cortesía');
      expect(texto).not.toContain('El documento tributario es el que emite el SII');
    });

    it('la boleta exenta no se llama igual que la afecta', async () => {
      const texto = textoDelPdf(await generarComprobante80mm({ ...aceptada, tipoDte: 41 }));

      expect(texto).toContain('BOLETA NO AFECTA O EXENTA ELECTRÓNICA');
    });

    /**
     * EL PAPEL TAL COMO LO ARMA EL CASO DE USO: el folio, el código del SII, el
     * timbre y la dirección de consulta llegan todos del mismo documento, que
     * los tiene desde que la venta se emitió. Es el papel de los primeros
     * minutos, el que el comerciante manda por WhatsApp apenas cobra.
     */
    it('CON TODO JUNTO SALE EL DOCUMENTO COMPLETO: nombre, folio, timbre y leyenda', async () => {
      const texto = textoDelPdf(
        await generarComprobante80mm({
          ...aceptada,
          timbreTed: '<TED version="1.0"><DD><RE>76123456-0</RE><F>1007</F></DD></TED>',
          urlConsulta: 'https://higestio.com/boleta/3f8d2a1c-0000-4000-8000-abcdef123456',
        }),
      );

      expect(texto).toContain('BOLETA ELECTRÓNICA N° 1007');
      expect(texto).toContain('Timbre Electrónico SII');
      expect(texto).toContain('Verifique en www.sii.cl');
      expect(texto).toContain('Revisa tu documento en el SII');
      expect(texto).not.toContain('Comprobante de cortesía');
      expect(texto).not.toContain('Folio del SII pendiente');
    });

    it('la factura también va con su nombre del SII', async () => {
      const texto = textoDelPdf(
        await generarComprobante80mm({ ...aceptada, tipoDocumento: 'factura', tipoDte: 33 }),
      );

      expect(texto).toContain('FACTURA ELECTRÓNICA N° 1007');
    });
  });

  it('escribe las cantidades por peso con coma decimal y su unidad', async () => {
    const texto = textoDelPdf(
      await generarComprobante80mm({
        ...base,
        lineas: [
          { descripcion: 'Queso mantecoso', cantidad: 0.755, unidad: 'kg', precioUnitario: 12990, total: 9807 },
        ],
      }),
    );

    expect(texto).toContain('0,755 kg');
  });

  it('imprime la rebaja de la línea, como el ticket del mostrador', async () => {
    const texto = textoDelPdf(
      await generarComprobante80mm({
        ...base,
        lineas: [
          { descripcion: 'Jamón', cantidad: 2, unidad: 'un', precioUnitario: 2490, descuento: 1000, total: 3980 },
        ],
        total: 3980,
      }),
    );

    expect(texto).toContain('Descuento');
    expect(texto).toContain('-$1.000');
  });

  it('sin rebaja no imprime el renglón del descuento', async () => {
    const texto = textoDelPdf(await generarComprobante80mm(base));

    expect(texto).not.toContain('Descuento');
  });

  it('omite exento, neto e IVA cuando son cero (una venta exenta no muestra IVA 19%)', async () => {
    const texto = textoDelPdf(
      await generarComprobante80mm({ ...base, neto: 0, iva: 0, exento: 4980 }),
    );

    expect(texto).toContain('Exento');
    expect(texto).not.toContain('IVA 19%');
  });

  /**
   * EL QR ES EL ÚNICO PUENTE ENTRE EL PAPEL Y LA CONSULTA PÚBLICA.
   *
   * La página pública existe y se entra con el identificador del documento,
   * que nadie puede adivinar: el enlace es la llave. Si el ticket no lo trae,
   * la llave no se entrega nunca y el comprador no tiene cómo verificar su
   * boleta, que es justo lo que el SII exige poder hacer.
   */
  /**
   * EL TIMBRE ES LO QUE CONVIERTE ESTE PAPEL EN LA REPRESENTACIÓN IMPRESA.
   *
   * El formato del SII lo pide como sección propia del documento, y pide la
   * leyenda de consulta DEBAJO de él. Sin timbre, el papel es de cortesía y
   * tiene que decirlo: lo que no puede hacer es declararse representación
   * impresa sin serlo.
   */
  describe('el timbre electrónico', () => {
    const TED = '<TED version="1.0"><DD><RE>76123456-0</RE><F>77</F></DD></TED>';
    const timbrada = { ...base, tipoDocumento: 'boleta', folio: 77, timbreTed: TED };

    it('CON TIMBRE EL PAPEL ES EL DOCUMENTO: deja de decir que es de cortesía', async () => {
      const texto = textoDelPdf(await generarComprobante80mm(timbrada));

      expect(texto).toContain('Timbre Electrónico SII');
      expect(texto).not.toContain('Comprobante de cortesía');
    });

    it('la leyenda del SII va debajo del timbre, que es donde el formato la pide', async () => {
      const texto = textoDelPdf(await generarComprobante80mm(timbrada));

      expect(texto.indexOf('Timbre Electrónico SII')).toBeLessThan(
        texto.indexOf('Verifique en www.sii.cl'),
      );
    });

    /**
     * IMPRIMIR EL TIMBRE ES OPCIONAL desde el 1 de enero de 2026 (Res. Ex. SII
     * N° 207, de 2025). Lo que hace al papel la representación impresa del
     * documento es el FOLIO, así que sin timbre la leyenda de consulta va igual
     * y el papel no vuelve a ser de cortesía.
     */
    it('SIN TIMBRE SIGUE SIENDO EL DOCUMENTO, y la leyenda del SII va igual', async () => {
      const texto = textoDelPdf(await generarComprobante80mm({ ...timbrada, timbreTed: null }));

      expect(texto).not.toContain('Timbre Electrónico SII');
      expect(texto).toContain('Verifique en www.sii.cl');
      expect(texto).not.toContain('Comprobante de cortesía');
    });

    it('una boleta SIN FOLIO no imprime el timbre ni la leyenda: todavía no es el documento', async () => {
      const texto = textoDelPdf(await generarComprobante80mm({ ...timbrada, folio: null }));

      expect(texto).not.toContain('Timbre Electrónico SII');
      expect(texto).not.toContain('Verifique en www.sii.cl');
      expect(texto).toContain('Comprobante de cortesía');
    });

    it('el comprobante interno nunca lo trae, porque no es un documento tributario', async () => {
      const texto = textoDelPdf(await generarComprobante80mm({ ...base, timbreTed: TED }));

      expect(texto).toContain('COMPROBANTE INTERNO');
      expect(texto).not.toContain('Timbre Electrónico SII');
    });

    it('el papel crece para darle lugar, en vez de cortarlo', async () => {
      const con = await generarComprobante80mm(timbrada);
      const sin = await generarComprobante80mm({ ...timbrada, timbreTed: null });

      expect(con.length).toBeGreaterThan(sin.length);
    });
  });

  describe('el QR de la consulta pública', () => {
    const URL = 'https://higestio.com/boleta/3f8d2a1c-0000-4000-8000-abcdef123456';
    const conQr = { ...base, tipoDocumento: 'boleta', folio: 77, urlConsulta: URL };

    it('IMPRIME LA DIRECCIÓN, para el que no puede escanear', async () => {
      const texto = textoDelPdf(await generarComprobante80mm(conQr));

      expect(texto).toContain('Revisa tu documento en el SII');
      expect(texto).toContain(URL);
    });

    it('dibuja una imagen, que es el símbolo', async () => {
      const conQrPdf = await generarComprobante80mm(conQr);
      const sinQrPdf = await generarComprobante80mm({ ...conQr, urlConsulta: null });

      // pdfkit registra cada imagen incrustada como un XObject de subtipo Image.
      expect(conQrPdf.includes(Buffer.from('/Subtype /Image'))).toBe(true);
      expect(sinQrPdf.includes(Buffer.from('/Subtype /Image'))).toBe(false);
    });

    it('el papel crece para darle lugar, en vez de cortarlo', async () => {
      const conQrPdf = await generarComprobante80mm(conQr);
      const sinQrPdf = await generarComprobante80mm({ ...conQr, urlConsulta: null });

      expect(conQrPdf.length).toBeGreaterThan(sinQrPdf.length);
    });

    it('SIN URL NO IMPRIME NADA: un enlace a una página vacía es peor que ninguno', async () => {
      const texto = textoDelPdf(await generarComprobante80mm({ ...conQr, urlConsulta: null }));

      expect(texto).not.toContain('Revisa tu documento en el SII');
    });

    it('el comprobante interno nunca lo trae, porque no es un documento tributario', async () => {
      const texto = textoDelPdf(await generarComprobante80mm(base));

      expect(texto).not.toContain('Revisa tu documento en el SII');
    });
  });

  it('funciona sin datos del emisor cargados', async () => {
    const texto = textoDelPdf(await generarComprobante80mm({ ...base, emisor: null }));

    expect(texto).toContain('Botillería La Esquina');
    expect(texto).not.toContain('RUT');
  });
  describe('la factura', () => {
    const factura: DatosComprobantePdf = {
      ...base,
      tipoDocumento: 'factura',
      tipoDte: 33,
      folio: 120,
      receptor: {
        rut: '76543210-3',
        razonSocial: 'Distribuidora del Sur Ltda',
        giro: 'Venta al por mayor',
        direccion: 'Los Aromos 123',
        comuna: 'Concepción',
      },
    };

    it('lleva los datos del cliente: razón social, RUT, giro y dirección', async () => {
      const texto = textoDelPdf(await generarComprobante80mm(factura));

      expect(texto).toContain('FACTURA ELECTRÓNICA N° 120');
      expect(texto).toContain('Distribuidora del Sur Ltda');
      expect(texto).toContain('RUT 76.543.210-3');
      expect(texto).toContain('Giro: Venta al por mayor');
      expect(texto).toContain('Los Aromos 123, Concepción');
    });

    it('la copia del cliente no es cedible', async () => {
      const texto = textoDelPdf(await generarComprobante80mm(factura));

      expect(texto).not.toContain('CEDIBLE');
      expect(texto).not.toContain('ACUSE DE RECIBO');
    });

    it('la copia cedible trae el acuse de recibo con su leyenda de la Ley 19.983', async () => {
      const texto = textoDelPdf(await generarComprobante80mm({ ...factura, cedible: true }));

      expect(texto).toContain('CEDIBLE');
      expect(texto).toContain('ACUSE DE RECIBO');
      expect(texto).toContain('Recinto:');
      expect(texto).toContain('Ley 19.983');
    });

    it('la nota de crédito dice a qué factura se refiere', async () => {
      const texto = textoDelPdf(
        await generarComprobante80mm({
          ...factura,
          tipoDte: 61,
          folio: 15,
          referencias: ['Factura electrónica N° 120 del 18/10/2026: devolución'],
        }),
      );

      expect(texto).toContain('NOTA DE CRÉDITO ELECTRÓNICA N° 15');
      // El renglón largo se parte en dos en los 80 mm.
      expect(texto).toContain('Referencia: Factura electrónica N° 120 del 18/10/2026');
    });

    it('la boleta no lleva cliente', async () => {
      const texto = textoDelPdf(await generarComprobante80mm({ ...base, tipoDocumento: 'boleta', tipoDte: 39, folio: 7 }));

      expect(texto).not.toContain('Cliente');
    });
  });

  describe('con el servidor en UTC (hallazgo F5.3 del ciclo fiscal)', () => {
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

    it('la boleta de las 22:30 del 01-12 en Chile se imprime con ese día y esa hora', async () => {
      // 22:30 del 01-12 en Chile (verano, UTC-3) son las 01:30 del 02-12 en UTC.
      const texto = textoDelPdf(await generarComprobante80mm({ ...base, fecha: new Date('2026-12-02T01:30:00.000Z') }));

      expect(texto).toContain('01/12/2026 22:30');
      expect(texto).not.toContain('02/12/2026');
    });
  });
});
