import { leerFoliosDePrueba } from './folios-de-prueba';

/** Un CAF con la forma del SII, sin firma ni llave: acá solo se leen las etiquetas. */
function caf({ td = '39', idk = '100', re = '78467868-7', d = '1', h = '20' } = {}): string {
  return (
    `<AUTORIZACION><CAF version="1.0"><DA><RE>${re}</RE><RS>GESTIO SPA</RS><TD>${td}</TD>` +
    `<RNG><D>${d}</D><H>${h}</H></RNG><FA>2026-09-10</FA><RSAPK><M>x</M><E>Aw==</E></RSAPK>` +
    `<IDK>${idk}</IDK></DA><FRMA algoritmo="SHA1withRSA">x</FRMA></CAF></AUTORIZACION>`
  );
}

describe('leerFoliosDePrueba', () => {
  it('acepta folios de boleta, del ambiente de pruebas y del RUT del negocio', () => {
    expect(leerFoliosDePrueba(caf(), '78.467.868-7')).toEqual({ desde: 1, hasta: 20 });
  });

  it('rechaza los de PRODUCCIÓN (IDK 300): son de verdad y el set los quemaría', () => {
    expect(() => leerFoliosDePrueba(caf({ idk: '300' }), '78467868-7')).toThrow('PRODUCCIÓN');
  });

  it('rechaza el archivo que no dice de qué ambiente es', () => {
    expect(() => leerFoliosDePrueba(caf({ idk: '' }), '78467868-7')).toThrow('ambiente de pruebas');
  });

  it('rechaza folios de otro tipo de documento', () => {
    expect(() => leerFoliosDePrueba(caf({ td: '33' }), '78467868-7')).toThrow('tipo 33');
  });

  it('rechaza folios de otro RUT', () => {
    expect(() => leerFoliosDePrueba(caf({ re: '10932507-4' }), '78467868-7')).toThrow('10932507-4');
  });

  it('rechaza lo que no es un archivo de folios', () => {
    expect(() => leerFoliosDePrueba('<html>hola</html>', '78467868-7')).toThrow('no parece');
  });
});
