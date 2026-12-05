import { enRiesgoPorLote, type LoteVigente } from './lotes-en-riesgo';

const lote = (id: string, fecha: string, cantidad: number, anotadoEn = '2026-11-01T10:00:00Z'): LoteVigente => ({
  id,
  fecha,
  cantidad,
  anotadoEn: new Date(anotadoEn),
});

describe('enRiesgoPorLote · lo vendido sale primero del lote más viejo', () => {
  it('dos lotes de 12 con 12 en la heladera: el viejo ya se vendió y el nuevo tiene las 12', () => {
    const r = enRiesgoPorLote([lote('viejo', '2026-12-01', 12), lote('nuevo', '2026-12-10', 12)], 12);

    expect(r.get('viejo')).toBe(0);
    expect(r.get('nuevo')).toBe(12);
  });

  it('el lote viejo queda en riesgo solo con lo que los nuevos no explican', () => {
    const r = enRiesgoPorLote([lote('viejo', '2026-12-01', 12), lote('nuevo', '2026-12-10', 12)], 15);

    expect(r.get('nuevo')).toBe(12);
    expect(r.get('viejo')).toBe(3);
  });

  it('nunca más de lo que se anotó, aunque haya más stock', () => {
    const r = enRiesgoPorLote([lote('unico', '2026-12-01', 12)], 40);

    expect(r.get('unico')).toBe(12);
  });

  it('sin stock, o con stock negativo, nada está en riesgo', () => {
    expect(enRiesgoPorLote([lote('a', '2026-12-01', 5)], 0).get('a')).toBe(0);
    expect(enRiesgoPorLote([lote('a', '2026-12-01', 5)], -3).get('a')).toBe(0);
  });

  it('dos lotes del mismo día: el anotado después es el más nuevo', () => {
    const r = enRiesgoPorLote(
      [lote('primero', '2026-12-01', 6, '2026-11-01T09:00:00Z'), lote('segundo', '2026-12-01', 6, '2026-11-02T09:00:00Z')],
      6,
    );

    expect(r.get('segundo')).toBe(6);
    expect(r.get('primero')).toBe(0);
  });

  it('lo que se pesa se reparte con sus decimales, sin sobras de coma flotante', () => {
    const r = enRiesgoPorLote([lote('a', '2026-12-01', 0.3), lote('b', '2026-12-02', 0.1)], 0.3);

    expect(r.get('b')).toBe(0.1);
    expect(r.get('a')).toBe(0.2);
  });
});
