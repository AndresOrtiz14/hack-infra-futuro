import { ColorHex } from './color-hex.vo';
import { ColorHexInvalidoException } from '../../tenancy.exceptions';

describe('ColorHex (VO)', () => {
  describe('RN-12: formato #RRGGBB estricto (se inyecta en CSS)', () => {
    it('acepta #RRGGBB y normaliza a mayúsculas', () => {
      expect(ColorHex.crear('#0070f3').valor).toBe('#0070F3');
      expect(ColorHex.crear(' #FF7043 ').valor).toBe('#FF7043');
    });

    it('rechaza formatos cortos, sin numeral o con caracteres extra', () => {
      expect(() => ColorHex.crear('#FFF')).toThrow(ColorHexInvalidoException);
      expect(() => ColorHex.crear('0070F3')).toThrow(ColorHexInvalidoException);
      expect(() => ColorHex.crear('#0070F3A')).toThrow(ColorHexInvalidoException);
      expect(() => ColorHex.crear('#00 0F3')).toThrow(ColorHexInvalidoException);
      expect(() => ColorHex.crear('')).toThrow(ColorHexInvalidoException);
    });

    it('rechaza intentos de inyección CSS', () => {
      expect(() => ColorHex.crear('#0070F3; background:url(x)')).toThrow(
        ColorHexInvalidoException,
      );
      expect(() => ColorHex.crear('red')).toThrow(ColorHexInvalidoException);
    });
  });

  it('igualdad estructural (case-insensitive por normalización)', () => {
    expect(ColorHex.crear('#0070f3').equals(ColorHex.crear('#0070F3'))).toBe(true);
    expect(ColorHex.crear('#0070F3').equals(ColorHex.crear('#00D4FF'))).toBe(false);
  });
});
