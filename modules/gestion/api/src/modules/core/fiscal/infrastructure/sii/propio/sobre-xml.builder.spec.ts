import { construirSetDte, envolverSetDte, type PartesDelSobre } from './sobre-xml.builder';

/**
 * EL SOBRE, QUE ES LO QUE DE VERDAD VIAJA AL SII.
 *
 * El camino feliz está probado contra el proveedor: se le manda un documento
 * nuestro, él devuelve su sobre, y el nuestro sale idéntico línea por línea con
 * la misma firma. Estos tests fijan las reglas que esa comparación tocó en un
 * solo caso, y las que son fáciles de romper sin darse cuenta.
 */
describe('El sobre que se manda al SII', () => {
  const BASE: PartesDelSobre = {
    rutEmisor: '76192083-9',
    rutEnvia: '11111111-1',
    fechaResolucion: '2014-08-22',
    numeroResolucion: 80,
    documentos: ['<DTE version="1.0">uno</DTE>'],
    tipoDte: 39,
    esBoleta: true,
    id: 'ENVIOBOLETA_13_08_2026_02_49',
    momento: new Date(2026, 7, 13, 2, 49, 30),
  };

  it('las boletas y el resto viajan en sobres distintos, que no son intercambiables', () => {
    const deBoletas = envolverSetDte('<SetDTE/>', '<Signature/>', true);
    const deFacturas = envolverSetDte('<SetDTE/>', '<Signature/>', false);

    expect(deBoletas).toContain('<EnvioBOLETA ');
    expect(deBoletas).toContain('EnvioBOLETA_v11.xsd');
    expect(deFacturas).toContain('<EnvioDTE ');
    expect(deFacturas).toContain('EnvioDTE_v10.xsd');
  });

  it('la carátula va en el orden que pide el SII', () => {
    const set = construirSetDte(BASE);

    const orden = [...set.matchAll(/<(RutEmisor|RutEnvia|RutReceptor|FchResol|NroResol|TmstFirmaEnv)>/g)].map(
      (m) => m[1],
    );
    expect(orden).toEqual([
      'RutEmisor',
      'RutEnvia',
      'RutReceptor',
      'FchResol',
      'NroResol',
      'TmstFirmaEnv',
    ]);
  });

  /**
   * `RutEnvia` es el dueño del certificado, no la empresa. En una sociedad es el
   * representante legal, así que casi nunca coinciden. Mandarlos cruzados hace
   * que el SII rechace el sobre completo.
   */
  it('QUIEN EMITE Y QUIEN ENVÍA SON DISTINTOS, y cada uno va en su lugar', () => {
    const set = construirSetDte(BASE);

    expect(set).toContain('<RutEmisor>76192083-9</RutEmisor>');
    expect(set).toContain('<RutEnvia>11111111-1</RutEnvia>');
  });

  it('el receptor del sobre es siempre el SII', () => {
    expect(construirSetDte(BASE)).toContain('<RutReceptor>60803000-K</RutReceptor>');
  });

  /**
   * El sobre declara cuántos documentos lleva. El SII contrasta lo declarado
   * contra lo que encuentra adentro y rechaza el sobre entero si no cuadra, así
   * que este número no se puede escribir a mano en ninguna parte.
   */
  it('EL INVENTARIO SE CUENTA SOLO, no se declara aparte', () => {
    const conTres = construirSetDte({
      ...BASE,
      documentos: ['<DTE>a</DTE>', '<DTE>b</DTE>', '<DTE>c</DTE>'],
    });

    expect(conTres).toContain('<TpoDTE>39</TpoDTE>');
    expect(conTres).toContain('<NroDTE>3</NroDTE>');
  });

  /**
   * Cada byte del SetDTE entra en el resumen que se firma. El proveedor cierra
   * el SetDTE pegado al último documento, y sus sobres el SII los acepta.
   */
  it('el cierre va pegado al último documento, sin salto en medio', () => {
    const set = construirSetDte(BASE);

    expect(set).toContain('</DTE></SetDTE>');
    expect(set).not.toContain('</DTE>\r\n</SetDTE>');
  });

  it('todo lo demás se separa con \\r\\n', () => {
    const set = construirSetDte(BASE);

    expect(set).toContain('<Caratula version="1.0">\r\n<RutEmisor>');
    expect(set).not.toMatch(/[^\r]\n/);
  });

  /**
   * El sobre declara la codificación en MAYÚSCULAS y el documento en
   * minúsculas. Es distinto texto, y como todo esto se firma byte a byte,
   * "arreglar" esa inconsistencia rompería la firma.
   */
  it('el sobre declara ISO-8859-1 en mayúsculas, como lo escribe el proveedor', () => {
    expect(envolverSetDte('<SetDTE/>', '<Signature/>', true).startsWith(
      '<?xml version="1.0" encoding="ISO-8859-1"?>',
    )).toBe(true);
  });

  it('la firma del sobre va después del SetDTE y antes de cerrar', () => {
    const sobre = envolverSetDte('<SetDTE>x</SetDTE>', '<Signature>y</Signature>', true);

    expect(sobre).toContain('<SetDTE>x</SetDTE>\r\n<Signature>y</Signature>\r\n</EnvioBOLETA>');
  });

  it('el mismo sobre da siempre el mismo XML', () => {
    expect(construirSetDte(BASE)).toBe(construirSetDte(BASE));
  });
});
