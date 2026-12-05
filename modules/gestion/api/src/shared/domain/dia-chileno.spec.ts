import { diaChileno, finDelDiaChileno, inicioDelDiaChileno } from './dia-chileno';

describe('diaChileno (el día calendario de Chile, no el de UTC)', () => {
  it('de noche en Chile todavía es HOY, aunque en UTC ya sea mañana', () => {
    // 2026-08-02 22:30 en Chile (invierno, UTC−4) = 2026-08-03 02:30 UTC.
    // Es la hora a la que cierran el restaurant y la botillería.
    expect(diaChileno(new Date('2026-08-03T02:30:00.000Z'))).toBe('2026-08-02');
  });

  it('respeta el horario de verano en vez de restar 4 horas fijas', () => {
    // 2026-01-14 23:30 en Chile (verano, UTC−3) = 2026-01-15 02:30 UTC.
    // Con un −4 a mano esto daría 2026-01-14 igual, pero por la razón
    // equivocada; el caso que lo delata es el borde de las 23:30 a 00:30.
    expect(diaChileno(new Date('2026-01-15T02:30:00.000Z'))).toBe('2026-01-14');
    // 2026-01-15 00:30 en Chile (UTC−3) = 2026-01-15 03:30 UTC. Con −4 fijo
    // esto daría 2026-01-14: un día entero de ventas cargado al día anterior.
    expect(diaChileno(new Date('2026-01-15T03:30:00.000Z'))).toBe('2026-01-15');
  });

  it('de día en Chile coincide con UTC', () => {
    expect(diaChileno(new Date('2026-08-02T14:00:00.000Z'))).toBe('2026-08-02');
  });

  it('la medianoche chilena arranca el día nuevo', () => {
    // 2026-08-03 00:00 en Chile (UTC−4) = 2026-08-03 04:00 UTC.
    expect(diaChileno(new Date('2026-08-03T04:00:00.000Z'))).toBe('2026-08-03');
    // Un segundo antes todavía es el 2.
    expect(diaChileno(new Date('2026-08-03T03:59:59.999Z'))).toBe('2026-08-02');
  });
});

describe('inicioDelDiaChileno / finDelDiaChileno (el día chileno como rango de instantes)', () => {
  it('un día de invierno va de 00:00 a 23:59:59.999 en Chile (UTC−4)', () => {
    expect(inicioDelDiaChileno('2026-08-17').toISOString()).toBe('2026-08-17T04:00:00.000Z');
    expect(finDelDiaChileno('2026-08-17').toISOString()).toBe('2026-08-18T03:59:59.999Z');
  });

  it('un día de verano va de 00:00 a 23:59:59.999 en Chile (UTC−3)', () => {
    expect(inicioDelDiaChileno('2026-01-15').toISOString()).toBe('2026-01-15T03:00:00.000Z');
    expect(finDelDiaChileno('2026-01-15').toISOString()).toBe('2026-01-16T02:59:59.999Z');
  });

  it('el cobro de las 21:00 cae en el día que el comerciante pide, no en el siguiente', () => {
    // 2026-08-17 21:00 en Chile = 2026-08-18 01:00 UTC.
    const cobro = new Date('2026-08-18T01:00:00.000Z');
    expect(cobro >= inicioDelDiaChileno('2026-08-17')).toBe(true);
    expect(cobro <= finDelDiaChileno('2026-08-17')).toBe(true);
  });

  it('el día que vuelve el horario de invierno dura 25 horas', () => {
    // La noche del sábado 4 de abril de 2026 la hora 23:00 se repite.
    const inicio = inicioDelDiaChileno('2026-04-04');
    const fin = finDelDiaChileno('2026-04-04');
    expect(inicio.toISOString()).toBe('2026-04-04T03:00:00.000Z');
    expect(fin.toISOString()).toBe('2026-04-05T03:59:59.999Z');
    expect(fin.getTime() + 1 - inicio.getTime()).toBe(25 * 60 * 60 * 1000);
  });

  it('el día que empieza el horario de verano arranca a la 01:00 y dura 23 horas', () => {
    // El domingo 6 de septiembre de 2026 las 00:00 no existen: se salta a la 01:00.
    const inicio = inicioDelDiaChileno('2026-09-06');
    const fin = finDelDiaChileno('2026-09-06');
    expect(inicio.toISOString()).toBe('2026-09-06T04:00:00.000Z');
    expect(fin.toISOString()).toBe('2026-09-07T02:59:59.999Z');
    expect(fin.getTime() + 1 - inicio.getTime()).toBe(23 * 60 * 60 * 1000);
  });

  it('los dos extremos son del mismo día chileno, y un milisegundo afuera ya no', () => {
    for (const dia of ['2026-01-15', '2026-04-04', '2026-04-05', '2026-08-17', '2026-09-05', '2026-09-06', '2026-12-31']) {
      const inicio = inicioDelDiaChileno(dia);
      const fin = finDelDiaChileno(dia);
      expect(diaChileno(inicio)).toBe(dia);
      expect(diaChileno(fin)).toBe(dia);
      expect(diaChileno(new Date(inicio.getTime() - 1))).not.toBe(dia);
      expect(diaChileno(new Date(fin.getTime() + 1))).not.toBe(dia);
    }
  });
});
