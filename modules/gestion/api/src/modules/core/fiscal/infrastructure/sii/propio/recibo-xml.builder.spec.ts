import {
  construirDocumentoRecibo,
  construirSetDeRecibos,
  DECLARACION_DE_LA_LEY,
  envolverEnvioRecibos,
  envolverRecibo,
} from './recibo-xml.builder';

/**
 * EL RECIBO DE MERCADERÍAS.
 *
 * Lo que estos tests cuidan es el texto de la declaración, que es fijo y es lo
 * único del archivo con efecto legal, y la estructura de dos firmas: cada recibo
 * firmado por separado dentro de un set que también se firma.
 */
describe('El recibo de mercaderías', () => {
  // La hora de la firma es un instante y sale en hora de Chile (F2.1). La fecha
  // del documento recibido, en cambio, vuelve como llegó (medianoche local).
  const MOMENTO = new Date('2026-09-11T18:53:19-03:00');

  const UN_RECIBO = {
    tipoDte: 33,
    folio: 1,
    fechaEmision: new Date(2026, 8, 11),
    rutEmisor: '78467868-7',
    rutReceptor: '76123456-0',
    montoTotal: 916995,
    recinto: 'Casa matriz',
    rutFirma: '21491046-2',
    id: 'RECIBO_33_1_1',
    momento: MOMENTO,
  };

  it('lleva la declaración de la ley palabra por palabra', () => {
    const documento = construirDocumentoRecibo(UN_RECIBO);

    // El esquema la declara con valor fijo. Cualquier diferencia, hasta una
    // tilde de más, invalida el recibo, y sin recibo válido la factura no tiene
    // mérito ejecutivo.
    expect(documento).toContain(`<Declaracion>${DECLARACION_DE_LA_LEY}</Declaracion>`);
    expect(DECLARACION_DE_LA_LEY).toContain('letra b) del Art. 4');
    expect(DECLARACION_DE_LA_LEY).toContain('Ley 19.983');
    expect(DECLARACION_DE_LA_LEY.endsWith('recibido(s).')).toBe(true);
    expect(/[áéíóúñ]/i.test(DECLARACION_DE_LA_LEY)).toBe(false);
  });

  it('el recibo apunta al documento y dice quién lo firmó y dónde recibió', () => {
    const documento = construirDocumentoRecibo(UN_RECIBO);

    expect(documento).toContain('<DocumentoRecibo ID="RECIBO_33_1_1">');
    expect(documento).toContain('<TipoDoc>33</TipoDoc>');
    expect(documento).toContain('<Folio>1</Folio>');
    expect(documento).toContain('<MntTotal>916995</MntTotal>');
    // Quién firma es una PERSONA, no la empresa: es quien recibió la entrega.
    expect(documento).toContain('<RutFirma>21491046-2</RutFirma>');
    expect(documento).toContain('<Recinto>Casa matriz</Recinto>');
    expect(documento).toContain('<TmstFirmaRecibo>2026-09-11T18:53:19</TmstFirmaRecibo>');
  });

  it('cada recibo se firma solo, y el set se firma otra vez', () => {
    const documento = construirDocumentoRecibo(UN_RECIBO);
    const recibo = envolverRecibo(documento, '<Signature>del recibo</Signature>');
    const set = construirSetDeRecibos({
      caratula: { rutResponde: '76123456-0', rutRecibe: '78467868-7' },
      recibos: [recibo],
      id: 'SET_1',
      momento: MOMENTO,
    });
    const envio = envolverEnvioRecibos(set, '<Signature>del set</Signature>');

    // Cada recibo puede cederse por separado, así que tiene que valer por sí
    // mismo fuera del sobre que lo trajo.
    expect(recibo).toContain('<Recibo version="1.0">');
    expect(recibo).toContain('<Signature>del recibo</Signature>');
    expect(set).toContain('<SetRecibos ID="SET_1">');
    expect(set).toContain('<TmstFirmaEnv>2026-09-11T18:53:19</TmstFirmaEnv>');
    expect(envio.indexOf('<Signature>del set</Signature>')).toBeGreaterThan(
      envio.indexOf('</SetRecibos>'),
    );
    expect(envio.trimEnd().endsWith('</EnvioRecibos>')).toBe(true);
  });
});
