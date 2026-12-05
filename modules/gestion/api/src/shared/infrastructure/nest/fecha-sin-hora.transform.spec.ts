import { fechaSinHoraAMediodiaLocal } from './fecha-sin-hora.transform';

describe('fechaSinHoraAMediodiaLocal', () => {
  it('un "YYYY-MM-DD" queda en el mismo día calendario, al mediodía local', () => {
    const d = fechaSinHoraAMediodiaLocal('2026-08-16') as Date;
    expect(d.getFullYear()).toBe(2026);
    expect(d.getMonth()).toBe(7);
    expect(d.getDate()).toBe(16);
    expect(d.getHours()).toBe(12);
  });

  it('un ISO con hora pasa como siempre', () => {
    const d = fechaSinHoraAMediodiaLocal('2026-08-16T15:30:00.000Z') as Date;
    expect(d.toISOString()).toBe('2026-08-16T15:30:00.000Z');
  });

  it('lo que no es texto no se toca', () => {
    const ya = new Date(2026, 0, 2);
    expect(fechaSinHoraAMediodiaLocal(ya)).toBe(ya);
    expect(fechaSinHoraAMediodiaLocal(undefined)).toBeUndefined();
  });
});
