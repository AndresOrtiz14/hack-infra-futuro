import { CodigoProducto } from './codigo-producto.vo';
import { CodigoProductoInvalidoException } from '../../catalogo.exceptions';

describe('CodigoProducto', () => {
  describe('RN-02: normalización', () => {
    it('normaliza a mayúsculas y recorta espacios de los bordes', () => {
      expect(CodigoProducto.crear('abc-01').valor).toBe('ABC-01');
      expect(CodigoProducto.crear('  vino750  ').valor).toBe('VINO750');
    });

    it('toString devuelve el valor normalizado', () => {
      expect(CodigoProducto.crear('sku1').toString()).toBe('SKU1');
    });
  });

  describe('RN-02: valores inválidos', () => {
    it('rechaza el código vacío o solo espacios', () => {
      expect(() => CodigoProducto.crear('')).toThrow(CodigoProductoInvalidoException);
      expect(() => CodigoProducto.crear('   ')).toThrow(CodigoProductoInvalidoException);
    });

    it('rechaza espacios internos', () => {
      expect(() => CodigoProducto.crear('AB 01')).toThrow(CodigoProductoInvalidoException);
      expect(() => CodigoProducto.crear('AB\t01')).toThrow(CodigoProductoInvalidoException);
    });

    it('rechaza códigos de más de 20 caracteres', () => {
      expect(() => CodigoProducto.crear('A'.repeat(21))).toThrow(CodigoProductoInvalidoException);
      expect(CodigoProducto.crear('A'.repeat(20)).valor).toHaveLength(20);
    });
  });

  describe('igualdad estructural', () => {
    it('dos códigos con el mismo valor normalizado son iguales', () => {
      expect(CodigoProducto.crear('abc').equals(CodigoProducto.crear(' ABC '))).toBe(true);
    });

    it('códigos distintos no son iguales', () => {
      expect(CodigoProducto.crear('ABC').equals(CodigoProducto.crear('ABD'))).toBe(false);
      expect(CodigoProducto.crear('ABC').equals(null)).toBe(false);
    });
  });

  describe('el UPC de 12 y su EAN-13 son el mismo código', () => {
    it('cada uno trae al otro como gemelo', () => {
      expect(CodigoProducto.crear('049000028911').formas).toEqual(['049000028911', '0049000028911']);
      expect(CodigoProducto.crear('0049000028911').formas).toEqual(['0049000028911', '049000028911']);
    });

    it('lo demás no tiene gemelo: un EAN-13 que no parte con cero, uno corto, un código interno', () => {
      expect(CodigoProducto.crear('7801610001196').formas).toEqual(['7801610001196']);
      expect(CodigoProducto.crear('7801').formas).toEqual(['7801']);
      expect(CodigoProducto.crear('pan01').formas).toEqual(['PAN01']);
    });
  });
});
