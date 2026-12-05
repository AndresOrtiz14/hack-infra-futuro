import { Plan } from './plan.vo';
import { PlanInvalidoException } from '../../tenancy.exceptions';

describe('Plan (VO)', () => {
  it('desdeCodigo acepta inicio, pyme y pro', () => {
    expect(Plan.desdeCodigo('inicio').equals(Plan.INICIO)).toBe(true);
    expect(Plan.desdeCodigo('pyme').equals(Plan.PYME)).toBe(true);
    expect(Plan.desdeCodigo('pro').equals(Plan.PRO)).toBe(true);
  });

  it('rechaza un plan desconocido', () => {
    expect(() => Plan.desdeCodigo('enterprise')).toThrow(PlanInvalidoException);
    expect(() => Plan.desdeCodigo('')).toThrow(PlanInvalidoException);
  });

  it('igualdad estructural', () => {
    expect(Plan.INICIO.equals(Plan.desdeCodigo('inicio'))).toBe(true);
    expect(Plan.INICIO.equals(Plan.PRO)).toBe(false);
  });
});
