import { codRefDesdeApi } from './codigo-referencia-sii.mapper';

describe('codRefDesdeApi', () => {
  it('mapea "anula" al código SII 1 (anula el documento de referencia)', () => {
    expect(codRefDesdeApi('anula')).toBe(1);
  });

  it('mapea "corrige_texto" al código SII 2 (corrige solo el texto)', () => {
    expect(codRefDesdeApi('corrige_texto')).toBe(2);
  });

  it('mapea "corrige_montos" al código SII 3 (corrige montos/valores)', () => {
    expect(codRefDesdeApi('corrige_montos')).toBe(3);
  });

  it('lanza un error si el código no es uno de los reconocidos', () => {
    expect(() => codRefDesdeApi('otro-valor')).toThrow('Código de referencia SII no reconocido: "otro-valor"');
  });
});
