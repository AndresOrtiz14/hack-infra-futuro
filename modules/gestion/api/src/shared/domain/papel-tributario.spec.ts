import { piezasDelPapel } from './papel-tributario';

/**
 * LO QUE SE PRUEBA ACÁ ES EL PAPEL QUE SE LLEVA EL CLIENTE.
 *
 * Dos cosas que el SII exige y que el papel se equivocaba: el nombre del
 * documento tiene que ir en palabras ("BOLETA ELECTRÓNICA", no "BOLETA"), y un
 * documento con folio ES la representación impresa del DTE, así que no puede
 * declararse comprobante de cortesía.
 */
describe('Las piezas del papel de una venta', () => {
  const boleta = { tipoDocumento: 'boleta', tipoDte: 39, folio: 1234, correlativo: 42 };

  it('titula con el nombre del SII en palabras, no con el tipo comercial', () => {
    expect(piezasDelPapel(boleta).titulo).toBe('BOLETA ELECTRÓNICA');
  });

  it.each([
    [39, 'BOLETA ELECTRÓNICA'],
    [41, 'BOLETA NO AFECTA O EXENTA ELECTRÓNICA'],
    [33, 'FACTURA ELECTRÓNICA'],
    [34, 'FACTURA NO AFECTA O EXENTA ELECTRÓNICA'],
    [52, 'GUÍA DE DESPACHO ELECTRÓNICA'],
  ])('el código %i se imprime como "%s"', (tipoDte, nombre) => {
    expect(piezasDelPapel({ ...boleta, tipoDte }).titulo).toBe(nombre);
  });

  it('el número del documento tributario es el FOLIO, y sin folio no hay número', () => {
    // Un papel que dice "BOLETA N° 42" con el correlativo interno pasa por
    // documento tributario con un número que el SII no conoce.
    expect(piezasDelPapel(boleta).numero).toBe('N° 1234');
    expect(piezasDelPapel({ ...boleta, folio: null }).numero).toBeNull();
    expect(piezasDelPapel({ ...boleta, folio: null }).folioPendiente).toBe(true);
  });

  it('CON FOLIO EL PAPEL ES EL DOCUMENTO, aunque el timbre no esté impreso', () => {
    // El timbre impreso es opcional desde el 1 de enero de 2026 (Res. Ex. SII
    // N° 207, de 2025): lo que hace al papel es el folio.
    const piezas = piezasDelPapel({ ...boleta, hayTimbre: false });

    expect(piezas.esRepresentacionImpresa).toBe(true);
    expect(piezas.conLeyendaSii).toBe(true);
    expect(piezas.conTimbre).toBe(false);
  });

  it('con timbre lo dibuja, y la leyenda sigue yendo', () => {
    const piezas = piezasDelPapel({ ...boleta, hayTimbre: true });

    expect(piezas.conTimbre).toBe(true);
    expect(piezas.conLeyendaSii).toBe(true);
  });

  it('SIN FOLIO NO ES EL DOCUMENTO todavía, y no se imprime el timbre ni la leyenda', () => {
    const piezas = piezasDelPapel({
      tipoDocumento: 'boleta',
      tipoDte: null,
      folio: null,
      correlativo: 42,
      hayTimbre: true,
    });

    expect(piezas.titulo).toBe('BOLETA');
    expect(piezas.esRepresentacionImpresa).toBe(false);
    expect(piezas.conTimbre).toBe(false);
    expect(piezas.conLeyendaSii).toBe(false);
  });

  it('el comprobante interno no es tributario: ni nombre del SII, ni folio, ni leyenda', () => {
    const piezas = piezasDelPapel({ tipoDocumento: 'ticket', folio: null, correlativo: 7, hayTimbre: true });

    expect(piezas.titulo).toBe('COMPROBANTE INTERNO');
    expect(piezas.numero).toBe('N° 7');
    expect(piezas.esRepresentacionImpresa).toBe(false);
    expect(piezas.conTimbre).toBe(false);
    expect(piezas.conLeyendaSii).toBe(false);
  });
});
