import { esDeUsoInterno, esEanValido, normalizarEan } from './ean';

describe('esEanValido (checksum GS1)', () => {
  it('acepta un EAN-13 chileno real (Coca-Cola, prefijo 780)', () => {
    expect(esEanValido('7801610001196')).toBe(true);
  });

  it('rechaza un EAN-13 con el dígito verificador cambiado', () => {
    expect(esEanValido('7801610001195')).toBe(false);
  });

  it('acepta un EAN-8 válido', () => {
    expect(esEanValido('96385074')).toBe(true);
  });

  it('rechaza códigos internos no numéricos y largos raros', () => {
    expect(esEanValido('CRISTAL1L')).toBe(false);
    expect(esEanValido('123456')).toBe(false);
    expect(esEanValido('')).toBe(false);
  });
});

describe('UPC-A y códigos de uso interno', () => {
  it('el UPC-A de 12 dígitos es válido y se iguala con su EAN-13 con cero adelante', () => {
    expect(esEanValido('049000028911')).toBe(true);
    expect(normalizarEan('049000028911')).toBe('0049000028911');
    expect(normalizarEan(' 7801610001196 ')).toBe('7801610001196');
  });

  it('los códigos de la balanza y del propio local son de uso interno', () => {
    expect(esDeUsoInterno('2000123004501')).toBe(true);
    expect(esDeUsoInterno('0200000000011')).toBe(true);
    expect(esDeUsoInterno('0400000000015')).toBe(true);
    expect(esDeUsoInterno('20000127')).toBe(true);
  });

  it('un código de fábrica no es de uso interno', () => {
    expect(esDeUsoInterno('7801610001196')).toBe(false);
    expect(esDeUsoInterno('049000028911')).toBe(false);
    expect(esDeUsoInterno('96385074')).toBe(false);
  });
});
