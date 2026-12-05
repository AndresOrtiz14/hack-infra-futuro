import { Money } from '@shared/domain/value-objects/money.vo';
import { ResumenCierre } from './resumen-cierre.vo';
import { ResumenCierreInvalidoException } from '../../tesoreria.exceptions';

/**
 * La foto del día que el cierre congela, y el descuadre que sale de ella.
 *
 * El descuadre es el número que mira el dueño: si da distinto de cero, falta o
 * sobra plata en el cajón. Que esté bien calculado y que el signo signifique lo
 * que dice es la diferencia entre detectar un faltante y discutirlo.
 */
describe('ResumenCierre · el arqueo del día', () => {
  const resumen = (valores: {
    cobros?: number;
    egresos?: number;
    ventas?: number;
    saldoInicial?: number;
    saldoFinal?: number;
  }) =>
    ResumenCierre.crear({
      cobros: Money.desdePesos(valores.cobros ?? 0),
      egresos: Money.desdePesos(valores.egresos ?? 0),
      ventasDelDia: Money.desdePesos(valores.ventas ?? 0),
      saldoInicial: Money.desdePesos(valores.saldoInicial ?? 0),
      saldoFinal: Money.desdePesos(valores.saldoFinal ?? 0),
    });

  describe('el descuadre', () => {
    it('da cero cuando la caja cuadra', () => {
      // Abrió con 50.000, entraron 120.000, salieron 30.000 → deberían quedar
      // 140.000, y quedaron 140.000.
      const cierre = resumen({ saldoInicial: 50000, cobros: 120000, egresos: 30000, saldoFinal: 140000 });

      expect(cierre.descuadre().pesos).toBe(0);
    });

    it('NEGATIVO ES FALTANTE: hay menos plata de la que debería', () => {
      // Es el caso que importa. Faltan 5.000 en el cajón.
      const cierre = resumen({ saldoInicial: 50000, cobros: 120000, egresos: 30000, saldoFinal: 135000 });

      expect(cierre.descuadre().pesos).toBe(-5000);
    });

    it('positivo es sobrante: hay más de la que debería', () => {
      // Tampoco es "no pasa nada": suele ser un vuelto mal dado.
      const cierre = resumen({ saldoInicial: 50000, cobros: 120000, egresos: 30000, saldoFinal: 143000 });

      expect(cierre.descuadre().pesos).toBe(3000);
    });

    it('las ventas del día NO entran en el descuadre', () => {
      // Y es a propósito: lo vendido con tarjeta no está en el cajón. Meterlo
      // haría que toda caja que acepta tarjeta pareciera tener un faltante.
      const conVentas = resumen({ saldoInicial: 10000, cobros: 5000, saldoFinal: 15000, ventas: 900000 });

      expect(conVentas.descuadre().pesos).toBe(0);
    });
  });

  describe('lo que no acepta', () => {
    it('cobros negativos: es una magnitud, no un movimiento', () => {
      expect(() => resumen({ cobros: -1 })).toThrow(ResumenCierreInvalidoException);
    });

    it('egresos negativos', () => {
      expect(() => resumen({ egresos: -1 })).toThrow(ResumenCierreInvalidoException);
    });

    it('ventas negativas', () => {
      expect(() => resumen({ ventas: -1 })).toThrow(ResumenCierreInvalidoException);
    });
  });

  it('los saldos SÍ pueden ser negativos: una cuenta puede quedar descubierta', () => {
    const descubierta = resumen({ saldoInicial: -20000, cobros: 5000, saldoFinal: -15000 });

    expect(descubierta.saldoFinal.pesos).toBe(-15000);
    expect(descubierta.descuadre().pesos).toBe(0);
  });
});
