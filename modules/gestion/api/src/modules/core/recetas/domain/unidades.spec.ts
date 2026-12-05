import { convertirALaUnidadDelStock, convertirALaUnidadDelStockEstricto } from './unidades';
import { UnidadDesconocidaException, UnidadesIncompatiblesException } from '../recetas.exceptions';

/**
 * Lo que se protege: que el cocinero escriba la receta en la unidad en que
 * piensa (gramos) aunque el stock esté en la unidad en que se compra (kilos).
 *
 * Sin esto había que escribir 0,3, y una coma corrida de lugar descuenta diez
 * veces más carne de la que se usó sin que nada avise.
 */
describe('convertir a la unidad del stock', () => {
  describe('peso', () => {
    it('300 gramos de un insumo que se stockea en kilos son 0,3', () => {
      expect(convertirALaUnidadDelStock(300, 'g', 'kg')).toBeCloseTo(0.3, 6);
    });

    it('y al revés: 2 kilos de algo que se lleva en gramos son 2000', () => {
      expect(convertirALaUnidadDelStock(2, 'kg', 'g')).toBeCloseTo(2000, 6);
    });

    it('acepta cómo lo escribe la gente: "Gr.", "Kilos", con mayúsculas y punto', () => {
      expect(convertirALaUnidadDelStock(500, 'Gr.', 'Kilos')).toBeCloseTo(0.5, 6);
    });
  });

  describe('volumen', () => {
    it('250 mililitros de algo que se stockea en litros son 0,25', () => {
      expect(convertirALaUnidadDelStock(250, 'ml', 'lt')).toBeCloseTo(0.25, 6);
    });

    it('los centímetros cúbicos son mililitros: así los escribe una carta de tragos', () => {
      expect(convertirALaUnidadDelStock(45, 'cc', 'lt')).toBeCloseTo(0.045, 6);
    });
  });

  describe('lo que NO se convierte', () => {
    it('de gramos a litros se NIEGA en vez de inventar', () => {
      // Necesitaría la densidad del ingrediente, que cambia por producto y que
      // el sistema no tiene. Devolver un número sería inventar el costo del plato.
      expect(() => convertirALaUnidadDelStock(300, 'g', 'lt')).toThrow(
        UnidadesIncompatiblesException,
      );
    });

    it('de unidades a kilos también se niega: media unidad de pan no son gramos', () => {
      expect(() => convertirALaUnidadDelStock(2, 'un', 'kg')).toThrow(
        UnidadesIncompatiblesException,
      );
    });
  });

  describe('lo que pasa tal cual', () => {
    it('la misma unidad no se toca', () => {
      expect(convertirALaUnidadDelStock(0.3, 'kg', 'kg')).toBe(0.3);
    });

    it('sin unidad en la receta, pasa tal cual: son todas las recetas que ya existen', () => {
      expect(convertirALaUnidadDelStock(0.3, null, 'kg')).toBe(0.3);
    });

    it('una unidad inventada del comerciante pasa tal cual', () => {
      // La unidad del catálogo es texto libre: "Bandeja", "Paquete", "Fuente".
      // No hay tabla que aplicar, y negarse a descontar sería peor.
      expect(convertirALaUnidadDelStock(2, 'Bandeja', 'Bandeja')).toBe(2);
      expect(convertirALaUnidadDelStock(2, 'Fuente', 'kg')).toBe(2);
    });
  });

  // Auditoría del 19-10: "kgs" contra "kg" pasaba por suerte, y "bolsa" contra
  // "kg" se tomaba como 1 kilo por bolsa.
  describe('al guardar la receta no se supone nada', () => {
    it('entiende cómo lo abrevia la gente: kgs, grs, lts, mls, unid', () => {
      expect(convertirALaUnidadDelStockEstricto(500, 'grs', 'kgs')).toBe(0.5);
      expect(convertirALaUnidadDelStockEstricto(1, 'kgs', 'kg')).toBe(1);
      expect(convertirALaUnidadDelStockEstricto(250, 'mls', 'lts')).toBe(0.25);
      expect(convertirALaUnidadDelStockEstricto(2, 'unid', 'un')).toBe(2);
    });

    it('una unidad que no conoce contra otra distinta se rechaza, en vez de tomarlas como iguales', () => {
      expect(() => convertirALaUnidadDelStockEstricto(1, 'bolsa', 'kg')).toThrow(
        UnidadDesconocidaException,
      );
      expect(() => convertirALaUnidadDelStockEstricto(1, 'Bandeja', 'Paquete')).toThrow(
        UnidadDesconocidaException,
      );
    });

    it('la misma unidad del comerciante, o sin unidad, pasa igual', () => {
      expect(convertirALaUnidadDelStockEstricto(2, 'Bandeja', 'bandeja')).toBe(2);
      expect(convertirALaUnidadDelStockEstricto(0.3, null, 'kg')).toBe(0.3);
    });

    it('sigue negándose entre familias distintas', () => {
      expect(() => convertirALaUnidadDelStockEstricto(300, 'ml', 'kg')).toThrow(
        UnidadesIncompatiblesException,
      );
    });
  });
});
