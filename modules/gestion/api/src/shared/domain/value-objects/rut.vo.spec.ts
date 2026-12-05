import { Rut } from './rut.vo';
import { RutInvalidoException } from '@shared/shared.exceptions';

describe('Rut (módulo 11, portado de core/domain/rut.py)', () => {
  it('acepta un RUT válido con puntos y lo normaliza', () => {
    const rut = Rut.crear('12.345.678-5');
    expect(rut.valor).toBe('12345678-5');
    expect(rut.formateado).toBe('12.345.678-5');
  });

  it('acepta DV K en minúscula (6-k)', () => {
    const rut = Rut.crear('6-k');
    expect(rut.valor).toBe('6-K');
  });

  it('calcula el DV 0 cuando el resto es 11', () => {
    // 76123456 → suma 110, 110 % 11 = 0 → DV '0'
    expect(Rut.digitoVerificador(76123456)).toBe('0');
    expect(Rut.crear('76.123.456-0').valor).toBe('76123456-0');
  });

  it('rechaza un DV incorrecto', () => {
    expect(() => Rut.crear('12345678-4')).toThrow(RutInvalidoException);
  });

  it('rechaza un RUT sin guion (DV ambiguo)', () => {
    expect(() => Rut.crear('123456785')).toThrow(RutInvalidoException);
  });

  it('rechaza cuerpo no numérico y vacíos', () => {
    expect(() => Rut.crear('abc-5')).toThrow(RutInvalidoException);
    expect(() => Rut.crear('')).toThrow(RutInvalidoException);
    expect(() => Rut.crear('-5')).toThrow(RutInvalidoException);
  });

  it('dos RUT con el mismo valor son iguales (VO estructural)', () => {
    expect(Rut.crear('12.345.678-5').equals(Rut.crear('12345678-5'))).toBe(true);
    expect(Rut.crear('12345678-5').equals(Rut.crear('6-K'))).toBe(false);
  });

  it('sobrevive el round-trip JSON del outbox (toJSON expone { valor } en vez de { props })', () => {
    const rut = Rut.crear('12.345.678-5');
    const rehidratado = JSON.parse(JSON.stringify(rut));
    expect(rehidratado).toEqual({ valor: '12345678-5' });
    expect(rehidratado.valor).toBe(rut.valor);
  });
});
