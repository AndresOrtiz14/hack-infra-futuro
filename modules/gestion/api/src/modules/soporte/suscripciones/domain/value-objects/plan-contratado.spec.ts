import {
  PeriodicidadInvalidaException,
  PlanDeCobroInvalidoException,
  PlanNoSeOfreceException,
} from '../../suscripciones.exceptions';
import { periodicidad, planContratado } from './plan-contratado';

describe('el plan que se paga', () => {
  it('se paga el plan único, y Pyme, que todavía llega de un front de antes, se entiende como ese', () => {
    expect(planContratado('inicio')).toBe('inicio');
    expect(planContratado('pyme')).toBe('inicio');
  });

  it('Pro existió pero ya no se vende: su error lo dice, y es el 400 de siempre', () => {
    expect(() => planContratado('pro')).toThrow(PlanNoSeOfreceException);
    expect(() => planContratado('pro')).toThrow('Ese plan ya no se ofrece: elige el plan HiGestio');
    expect(new PlanNoSeOfreceException().code).toBe('PLAN_NO_SE_OFRECE');
  });

  it('un plan que nunca existió es otro error: no existe', () => {
    expect(() => planContratado('gratis')).toThrow(PlanDeCobroInvalidoException);
    expect(() => planContratado('PYME')).toThrow(PlanDeCobroInvalidoException);
  });
});

describe('cada cuánto se cobra', () => {
  it('mensual o anual', () => {
    expect(periodicidad('mensual')).toBe('mensual');
    expect(periodicidad('anual')).toBe('anual');
  });

  it('cualquier otra cosa no existe', () => {
    expect(() => periodicidad('semestral')).toThrow(PeriodicidadInvalidaException);
    expect(() => periodicidad('ANUAL')).toThrow(PeriodicidadInvalidaException);
  });
});
