import { TasaIva } from './tasa-iva.vo';
import { Money } from './money.vo';
import { TasaIvaInvalidaException } from '@shared/shared.exceptions';

describe('TasaIva (Chile: 19% único o exento)', () => {
  it('expone las dos tasas del régimen chileno', () => {
    expect(TasaIva.IVA_19.porcentaje).toBe(19);
    expect(TasaIva.EXENTO.porcentaje).toBe(0);
    expect(TasaIva.EXENTO.esExenta()).toBe(true);
    expect(TasaIva.IVA_19.esExenta()).toBe(false);
  });

  it('se crea desde código persistido', () => {
    expect(TasaIva.desdeCodigo('19')).toBe(TasaIva.IVA_19);
    expect(TasaIva.desdeCodigo('0')).toBe(TasaIva.EXENTO);
  });

  it('rechaza tasas argentinas u otros códigos', () => {
    expect(() => TasaIva.desdeCodigo('21')).toThrow(TasaIvaInvalidaException);
    expect(() => TasaIva.desdeCodigo('10.5')).toThrow(TasaIvaInvalidaException);
    expect(() => TasaIva.desdeCodigo('')).toThrow(TasaIvaInvalidaException);
  });

  it('calcula el IVA sobre un neto redondeando al peso', () => {
    expect(TasaIva.IVA_19.montoIvaSobre(Money.desdePesos(10000)).pesos).toBe(1900);
    expect(TasaIva.IVA_19.montoIvaSobre(Money.desdePesos(999)).pesos).toBe(190);
    expect(TasaIva.EXENTO.montoIvaSobre(Money.desdePesos(10000)).pesos).toBe(0);
  });
});
