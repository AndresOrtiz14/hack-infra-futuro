import { FormaPago } from './forma-pago.vo';

describe('FormaPago', () => {
  it('RN-XX: permite recrear desde string válido', () => {
    const contado = FormaPago.desdeString('contado');
    expect(contado.esIgual(FormaPago.contado())).toBe(true);
  });

  it('RN-XX: falla al recrear con string inválido', () => {
    expect(() => FormaPago.desdeString('invalido')).toThrow('La forma de pago \'invalido\' no es válida.');
  });
});
