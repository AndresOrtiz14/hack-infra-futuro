import { fechaDeFlow, finDePeriodoDeFlow } from './fechas-de-flow';

describe('las fechas de Flow', () => {
  it('lee la hora de reloj de Chile en invierno (UTC-4)', () => {
    expect(fechaDeFlow('2026-07-15 10:30:00')?.toISOString()).toBe('2026-07-15T14:30:00.000Z');
  });

  it('lee la hora de reloj de Chile en verano (UTC-3)', () => {
    expect(fechaDeFlow('2026-01-15 10:30:00')?.toISOString()).toBe('2026-01-15T13:30:00.000Z');
  });

  it('acepta la fecha sola y la variante mal escrita de la documentación', () => {
    expect(fechaDeFlow('2026-07-15')?.toISOString()).toBe('2026-07-15T04:00:00.000Z');
    expect(fechaDeFlow('2026-07-15 10:30.15')?.toISOString()).toBe('2026-07-15T14:30:15.000Z');
  });

  it('lo que no viene o no se entiende es null, no una fecha inventada', () => {
    expect(fechaDeFlow(null)).toBeNull();
    expect(fechaDeFlow(undefined)).toBeNull();
    expect(fechaDeFlow('')).toBeNull();
    expect(fechaDeFlow('mañana')).toBeNull();
  });

  describe('el fin de un período', () => {
    it('a las 00:00 cubre el día entero: termina al empezar el día siguiente', () => {
      // El importe del ejemplo de Flow: 2018-06-27 al 2018-07-26, siguiente
      // intento el 2018-07-27.
      expect(finDePeriodoDeFlow('2018-07-26 00:00:00')?.toISOString()).toBe('2018-07-27T04:00:00.000Z');
    });

    it('cruza el fin de mes y el cambio de horario sin correrse de hora', () => {
      // En 2026 Chile vuelve a UTC-3 el primer domingo de septiembre.
      expect(finDePeriodoDeFlow('2026-09-05 00:00:00')?.toISOString()).toBe('2026-09-06T04:00:00.000Z');
      expect(finDePeriodoDeFlow('2026-09-30 00:00:00')?.toISOString()).toBe('2026-10-01T03:00:00.000Z');
    });

    it('con otra hora respeta el instante que manda Flow', () => {
      expect(finDePeriodoDeFlow('2026-07-26 23:59:59')?.toISOString()).toBe('2026-07-27T03:59:59.000Z');
    });
  });
});
