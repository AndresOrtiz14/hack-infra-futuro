import { XmlDeFacturaIlegibleException } from '../../compras.exceptions';
import { leerDocumentosDelProveedor } from './documento-del-proveedor';
import {
  armarFactura,
  DUN_CAJA_CERVEZA,
  ENVIO_DE_LA_DISTRIBUIDORA,
  RUT_BOTILLERIA,
  RUT_DISTRIBUIDORA,
} from './factura-de-prueba.fixture';

describe('leer la factura del proveedor desde su XML', () => {
  const [factura, nota] = leerDocumentosDelProveedor(ENVIO_DE_LA_DISTRIBUIDORA);

  it('un envío con dos documentos trae los dos', () => {
    expect(leerDocumentosDelProveedor(ENVIO_DE_LA_DISTRIBUIDORA)).toHaveLength(2);
    expect(factura.tipoDte).toBe(33);
    expect(nota.tipoDte).toBe(61);
  });

  it('lee la cabecera: folio, fechas, emisor y receptor', () => {
    expect(factura.folio).toBe(4521);
    expect(factura.fechaEmision).toBe('2026-10-09');
    expect(factura.fechaVencimiento).toBe('2026-11-08');
    expect(factura.emisor.rut).toBe(RUT_DISTRIBUIDORA);
    expect(factura.emisor.giro).toBe('DISTRIBUCION DE BEBIDAS Y LICORES');
    expect(factura.receptor.rut).toBe(RUT_BOTILLERIA);
  });

  it('decodifica las entidades: "&amp;" es "&"', () => {
    expect(factura.emisor.razonSocial).toBe('DISTRIBUIDORA DEL SUR & CIA LTDA');
  });

  it('lee los totales, con un impuesto adicional por tipo', () => {
    expect(factura.totales).toEqual({
      neto: 38514,
      exento: null,
      iva: 7318,
      impuestos: [
        { tipo: '26', tasa: 20.5, monto: 4822 },
        { tipo: '27', tasa: 10, monto: 1058 },
      ],
      total: 51712,
      noFacturable: 2400,
    });
  });

  it('lee cada renglón con todos sus códigos, su unidad y su impuesto adicional', () => {
    expect(factura.renglones).toHaveLength(4);
    expect(factura.renglones[0]).toEqual({
      numero: 1,
      codigos: [
        { tipo: 'INT1', valor: 'CER-350' },
        { tipo: 'DUN14', valor: DUN_CAJA_CERVEZA },
      ],
      indicadorExencion: null,
      nombre: 'CERVEZA CRISTAL LATA 350CC',
      descripcion: null,
      cantidad: 2,
      unidad: 'CJ',
      precioUnitario: 12000,
      codigoImpuestoAdicional: '26',
      monto: 24000,
    });
    expect(factura.renglones[3].indicadorExencion).toBe(3);
  });

  it('lee el descuento general y la guía a la que se refiere', () => {
    expect(factura.descuentosGlobales).toEqual([
      { movimiento: 'D', tipoValor: '%', valor: 2, indicadorExencion: null },
    ]);
    expect(factura.referencias).toEqual([
      { tipoDocumento: '52', folio: '8801', codigo: null, razon: null },
    ]);
  });

  it('acepta el DTE suelto, sin sobre, y con prefijo de espacio de nombres', () => {
    const [doc] = leerDocumentosDelProveedor(
      armarFactura({ prefijo: 'sii', neto: 1000, iva: 190, total: 1190, renglones: [{ nombre: 'ARROZ', monto: 1000 }] }),
    );
    expect(doc.folio).toBe(100);
    expect(doc.renglones[0].nombre).toBe('ARROZ');
  });

  it('lee la marca de precios con IVA incluido', () => {
    const [doc] = leerDocumentosDelProveedor(
      armarFactura({ montosBrutos: true, neto: 1000, iva: 190, total: 1190, renglones: [{ nombre: 'X', monto: 1190 }] }),
    );
    expect(doc.montosBrutos).toBe(true);
  });

  it('el acuse o la respuesta de un documento se rechaza diciendo qué es', () => {
    expect(() =>
      leerDocumentosDelProveedor('<?xml version="1.0"?><RespuestaDTE><Resultado/></RespuestaDTE>'),
    ).toThrow(/respuesta o el acuse/);
  });

  it('un XML que no trae facturas se rechaza', () => {
    expect(() => leerDocumentosDelProveedor('<?xml version="1.0"?><Algo/>')).toThrow(
      XmlDeFacturaIlegibleException,
    );
  });

  it('un comentario no se lee como dato: el folio del comentario no es el folio', () => {
    const xml = armarFactura({ folio: 4521, total: 100, renglones: [{ nombre: 'X', monto: 100 }] }).replace(
      '<IdDoc>',
      '<IdDoc><!-- <Folio>1</Folio> -->',
    );
    expect(leerDocumentosDelProveedor(xml)[0].folio).toBe(4521);
  });

  it('una entidad fuera de Unicode no revienta: se deja como vino', () => {
    const xml = armarFactura({ razonSocial: 'RARO &#x110000; SPA', total: 100, renglones: [{ nombre: 'X', monto: 100 }] });
    expect(leerDocumentosDelProveedor(xml)[0].emisor.razonSocial).toBe('RARO &#x110000; SPA');
  });

  it('una factura con la fecha ilegible se rechaza en vez de quedar con la fecha de hoy', () => {
    const xml = armarFactura({ fecha: '09/10/2026', total: 100, renglones: [{ nombre: 'X', monto: 100 }] });
    expect(() => leerDocumentosDelProveedor(xml)).toThrow(/fecha de emisión/);
  });

  describe('un archivo armado para colgar el servidor', () => {
    // La primera versión tardaba 90 segundos con 1,4 MB de esto, y mientras
    // tanto no atendía a ningún otro negocio.
    const relleno = (pedazo: string) => pedazo.repeat(Math.ceil(1_400_000 / pedazo.length));

    it.each([
      ['timbres sin cerrar', '<TED version="1.0">'],
      ['documentos sin cerrar', '<Documento>'],
      ['renglones sin cerrar', '<Detalle>'],
      ['aperturas sin el ">"', '<TED '],
    ])('%s se descarta en menos de un segundo', (_, pedazo) => {
      const xml = `<?xml version="1.0"?><EnvioDTE>${relleno(pedazo)}</EnvioDTE>`;
      const inicio = Date.now();
      expect(() => leerDocumentosDelProveedor(xml)).toThrow(XmlDeFacturaIlegibleException);
      expect(Date.now() - inicio).toBeLessThan(1000);
    });
  });

  it('una factura sin folio o sin total se rechaza en vez de cargarse a medias', () => {
    const sinFolio = armarFactura({ total: 100, renglones: [{ nombre: 'X', monto: 100 }] }).replace(
      /<Folio>100<\/Folio>/,
      '',
    );
    expect(() => leerDocumentosDelProveedor(sinFolio)).toThrow(XmlDeFacturaIlegibleException);
  });
});
