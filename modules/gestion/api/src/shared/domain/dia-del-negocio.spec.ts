import {
  diaDelNegocio,
  esFinDelDiaValido,
  finDelDia,
  finDelDiaDelNegocio,
  inicioDelDiaDelNegocio,
  minutosDelFinDelDia,
} from './dia-del-negocio';
import { finDelDiaChileno, inicioDelDiaChileno } from './dia-chileno';

describe('el día del negocio', () => {
  it('con el corte a medianoche es el día del calendario de siempre', () => {
    expect(inicioDelDiaDelNegocio('2026-10-16', '00:00')).toEqual(inicioDelDiaChileno('2026-10-16'));
    expect(finDelDiaDelNegocio('2026-10-16', null)).toEqual(finDelDiaChileno('2026-10-16'));
  });

  it('una botillería que termina su día a las 05:00: el viernes 16 va hasta las 04:59 del sábado', () => {
    // Octubre: Chile en horario de verano (UTC−3).
    expect(inicioDelDiaDelNegocio('2026-10-16', '05:00').toISOString()).toBe('2026-10-16T08:00:00.000Z');
    expect(finDelDiaDelNegocio('2026-10-16', '05:00').toISOString()).toBe('2026-10-17T07:59:59.999Z');
  });

  it('lo vendido a la 01:30 del sábado es del viernes; a las 05:00 ya es del sábado', () => {
    expect(diaDelNegocio(new Date('2026-10-17T04:30:00.000Z'), '05:00')).toBe('2026-10-16');
    expect(diaDelNegocio(new Date('2026-10-17T08:00:00.000Z'), '05:00')).toBe('2026-10-17');
    // Con el corte a medianoche, la 01:30 es del sábado.
    expect(diaDelNegocio(new Date('2026-10-17T04:30:00.000Z'), '00:00')).toBe('2026-10-17');
  });

  it('en invierno (UTC−4) también corta a la hora de Chile', () => {
    expect(inicioDelDiaDelNegocio('2026-07-10', '05:00').toISOString()).toBe('2026-07-10T09:00:00.000Z');
  });

  it('solo acepta una hora entre las 00:00 y las 12:00; lo demás es la medianoche', () => {
    expect(esFinDelDiaValido('05:00')).toBe(true);
    expect(esFinDelDiaValido('12:00')).toBe(true);
    expect(esFinDelDiaValido('13:00')).toBe(false);
    expect(esFinDelDiaValido('5:00')).toBe(false);
    expect(finDelDia('25:00')).toBe('00:00');
    expect(minutosDelFinDelDia('05:30')).toBe(330);
    expect(minutosDelFinDelDia(undefined)).toBe(0);
  });
});
