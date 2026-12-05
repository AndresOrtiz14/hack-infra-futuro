import { TipoDte } from '../../domain/value-objects/tipo-dte.vo';
import { armarFacturaDePruebas, documentoAceptadoDePruebas, RECEPTOR_DE_PRUEBAS } from './factura-de-pruebas';
import { datosDeLaRepresentacionImpresa, generarRepresentacionImpresa } from './representacion-impresa';

/**
 * EL PAPEL DE LA FACTURA, que hasta acá el canal propio no tenía: el adapter
 * lanzaba "no genera el PDF del DTE todavía".
 */
describe('La representación impresa del documento', () => {
  const factura = armarFacturaDePruebas();
  const documento = documentoAceptadoDePruebas(factura);

  it('es el mismo papel de 80 mm, con el nombre del SII, el folio y el timbre del XML', () => {
    const datos = datosDeLaRepresentacionImpresa(documento);

    expect(datos.tipoDte).toBe(33);
    expect(datos.folio).toBe(10);
    expect(datos.timbreTed).toMatch(/^<TED[\s\S]*<\/TED>$/);
    expect(datos.total).toBe(1999);
    expect(datos.lineas.map((l) => l.descripcion)).toEqual(['ACEITE 1 LITRO', 'ARROZ 1 KILO']);
  });

  it('lleva al cliente con su RUT, razón social, giro y dirección', () => {
    expect(datosDeLaRepresentacionImpresa(documento).receptor).toEqual({
      rut: RECEPTOR_DE_PRUEBAS.rut,
      razonSocial: RECEPTOR_DE_PRUEBAS.razonSocial,
      giro: RECEPTOR_DE_PRUEBAS.giro,
      direccion: RECEPTOR_DE_PRUEBAS.direccion,
      comuna: RECEPTOR_DE_PRUEBAS.comuna,
    });
  });

  it('la copia cedible solo existe en la factura', () => {
    expect(datosDeLaRepresentacionImpresa(documento, { cedible: true }).cedible).toBe(true);
    expect(datosDeLaRepresentacionImpresa(documento).cedible).toBe(false);

    const nota = documentoAceptadoDePruebas(armarFacturaDePruebas({ tipoDte: TipoDte.NOTA_CREDITO }));
    expect(datosDeLaRepresentacionImpresa(nota, { cedible: true }).cedible).toBe(false);
  });

  it('la nota dice a qué documento se refiere', () => {
    const nota = documentoAceptadoDePruebas(armarFacturaDePruebas({ tipoDte: TipoDte.NOTA_CREDITO, folio: 3 }), {
      datos: {
        referencia: {
          tipoDocumento: 'factura',
          numero: 120,
          fecha: new Date('2026-10-18T12:00:00-03:00'),
          motivo: 'Devolución',
          codigoReferencia: 1,
          folioReferencia: 120,
          tipoDteReferencia: 33,
        },
      },
    });

    expect(datosDeLaRepresentacionImpresa(nota).referencias).toEqual([
      'Factura electrónica N° 120 del 18/10/2026: Devolución',
    ]);
  });

  it('al consumidor final no se lo imprime como cliente', () => {
    const alMostrador = documentoAceptadoDePruebas(factura, {
      datos: { receptor: { rut: '66666666-6', razonSocial: null, giro: null, direccion: null, comuna: null, ciudad: null } },
    });

    expect(datosDeLaRepresentacionImpresa(alMostrador).receptor).toBeNull();
  });

  it('el casco va aparte del exento en la factura, como en el XML, y en la boleta va como no afecto (24-10-2026)', () => {
    const conCasco = {
      totales: { neto: 1680, exento: 600, iva: 319, total: 2599 },
      detalles: [
        ...factura.datos.detalles,
        { numeroLinea: 3, nombre: 'Envase en garantía', cantidad: 2, precioUnitario: 300, monto: 600, exenta: true, unidadMedida: 'UN', garantiaEnvase: true },
      ],
    };
    const enFactura = datosDeLaRepresentacionImpresa(documentoAceptadoDePruebas(factura, { datos: conCasco }));
    expect(enFactura.exento).toBe(0);
    expect(enFactura.garantiaEnvases).toBe(600);
    expect(enFactura.total).toBe(2599);

    const boleta = documentoAceptadoDePruebas(armarFacturaDePruebas({ tipoDte: TipoDte.BOLETA }), { datos: conCasco });
    const enBoleta = datosDeLaRepresentacionImpresa(boleta);
    expect(enBoleta.exento).toBe(600);
    expect(enBoleta.garantiaEnvases).toBeUndefined();
  });

  it('sale un PDF', async () => {
    const pdf = await generarRepresentacionImpresa(documento, { cedible: true });

    expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
  });

  it('la guía de despacho se llama como el SII y dice por qué se mueve la mercadería (24-10-2026)', async () => {
    const guia = documentoAceptadoDePruebas(armarFacturaDePruebas({ tipoDte: TipoDte.GUIA_DESPACHO, folio: 5 }), {
      datos: { indicadorTraslado: 5 },
    });
    const datos = datosDeLaRepresentacionImpresa(guia);
    expect(datos.tipoDte).toBe(52);
    expect(datos.mensajePie).toBe('Traslado interno entre locales, no constituye venta');
    const pdf = await generarRepresentacionImpresa(guia);
    expect(pdf.subarray(0, 4).toString()).toBe('%PDF');
  });

  it('la guía sale en hoja carta y la factura sigue en el papel de 80 mm (25-10-2026)', async () => {
    const guia = documentoAceptadoDePruebas(armarFacturaDePruebas({ tipoDte: TipoDte.GUIA_DESPACHO, folio: 5 }), {
      datos: { indicadorTraslado: 1 },
    });

    const papelDeLaGuia = (await generarRepresentacionImpresa(guia)).toString('latin1');
    const papelDeLaFactura = (await generarRepresentacionImpresa(documento)).toString('latin1');

    expect(papelDeLaGuia).toMatch(/\/MediaBox \[0 0 612 792\]/);
    expect(papelDeLaFactura).not.toMatch(/\/MediaBox \[0 0 612 792\]/);
    expect(papelDeLaFactura).toMatch(/\/MediaBox \[0 0 226\.77/);
  });

  it('la guía en carta lleva el motivo, la entrega y la resolución del emisor, sin tocar el XML', () => {
    const guia = documentoAceptadoDePruebas(armarFacturaDePruebas({ tipoDte: TipoDte.GUIA_DESPACHO, folio: 5 }), {
      datos: {
        indicadorTraslado: 5,
        transporte: { direccionDestino: 'BARROS ARANA 512', comunaDestino: 'CONCEPCION' },
      },
    });

    const datos = datosDeLaRepresentacionImpresa(guia);
    expect(datos.motivoTraslado).toBe('Traslado interno entre locales, no constituye venta');
    expect(datos.direccionEntrega).toBe('BARROS ARANA 512, CONCEPCION');
    expect(datos.resolucionSii).toEqual({ numero: 80, fecha: '2014-08-22' });
    // La unidad regional del SII no está en el emisor: no se inventa.
    expect(datos.unidadSii).toBeUndefined();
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

    it('la nota cita la venta de las 22:30 del 01-12 con el día de Chile', () => {
      const nota = documentoAceptadoDePruebas(armarFacturaDePruebas({ tipoDte: TipoDte.NOTA_CREDITO, folio: 4 }), {
        datos: {
          referencia: {
            tipoDocumento: 'factura',
            numero: 121,
            fecha: new Date('2026-12-02T01:30:00.000Z'),
            motivo: 'Devolución',
            codigoReferencia: 1,
            folioReferencia: 121,
            tipoDteReferencia: 33,
          },
        },
      });

      expect(datosDeLaRepresentacionImpresa(nota).referencias).toEqual([
        'Factura electrónica N° 121 del 01/12/2026: Devolución',
      ]);
    });
  });
});
