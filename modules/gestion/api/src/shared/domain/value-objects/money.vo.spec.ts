import { Money } from './money.vo';
import { MontoInvalidoException } from '@shared/shared.exceptions';

describe('Money (CLP entero)', () => {
  it('crea montos enteros y expone pesos', () => {
    expect(Money.desdePesos(1500).pesos).toBe(1500);
    expect(Money.cero().pesos).toBe(0);
  });

  it('rechaza decimales, NaN e infinitos', () => {
    expect(() => Money.desdePesos(10.5)).toThrow(MontoInvalidoException);
    expect(() => Money.desdePesos(NaN)).toThrow(MontoInvalidoException);
    expect(() => Money.desdePesos(Infinity)).toThrow(MontoInvalidoException);
  });

  it('suma y resta devolviendo nuevos VOs (inmutable)', () => {
    const a = Money.desdePesos(1000);
    const b = Money.desdePesos(300);
    expect(a.sumar(b).pesos).toBe(1300);
    expect(a.restar(b).pesos).toBe(700);
    expect(a.pesos).toBe(1000);
  });

  it('multiplica por factor decimal redondeando al peso', () => {
    expect(Money.desdePesos(1000).multiplicarPor(0.19).pesos).toBe(190);
    expect(Money.desdePesos(999).multiplicarPor(0.19).pesos).toBe(190); // 189.81 → 190
    expect(Money.desdePesos(1490).multiplicarPor(2.5).pesos).toBe(3725);
  });

  it('admite negativos (saldos) y los reporta', () => {
    const deuda = Money.desdePesos(-500);
    expect(deuda.esNegativo()).toBe(true);
    expect(deuda.negado().pesos).toBe(500);
  });

  it('compara montos', () => {
    expect(Money.desdePesos(2).esMayorQue(Money.desdePesos(1))).toBe(true);
    expect(Money.desdePesos(1).esMenorQue(Money.desdePesos(2))).toBe(true);
    expect(Money.desdePesos(5).equals(Money.desdePesos(5))).toBe(true);
  });

  it('sobrevive el round-trip JSON del outbox (toJSON expone { pesos } en vez de { props })', () => {
    const money = Money.desdePesos(1500);
    const rehidratado = JSON.parse(JSON.stringify(money));
    expect(rehidratado).toEqual({ pesos: 1500 });
    expect(rehidratado.pesos).toBe(money.pesos);
  });

  it('toJSON también sobrevive dentro de un objeto/evento anidado', () => {
    const evento = { total: Money.desdePesos(-250) };
    const rehidratado = JSON.parse(JSON.stringify(evento));
    expect(rehidratado.total.pesos).toBe(-250);
  });
});
