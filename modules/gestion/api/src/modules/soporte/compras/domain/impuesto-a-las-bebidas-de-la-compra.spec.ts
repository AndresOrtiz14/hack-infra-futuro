import { calcularIlaDeLaCompra } from './impuesto-a-las-bebidas-de-la-compra';
import { ImpuestoALasBebidasInvalidoException } from '../compras.exceptions';

describe('el impuesto a las bebidas de una compra a mano', () => {
  it('el pisco de $10.000 neto paga $3.150', () => {
    const { porCodigo, porLinea } = calcularIlaDeLaCompra([{ codigoIla: '24', neto: 10_000 }]);
    expect(porCodigo).toEqual([{ codigo: '24', tasa: 31.5, monto: 3150 }]);
    expect(porLinea).toEqual([3150]);
  });

  it('lo que no paga queda en cero y no aparece en el detalle', () => {
    const { porCodigo, porLinea } = calcularIlaDeLaCompra([
      { codigoIla: null, neto: 5_000 },
      { codigoIla: '27', neto: 2_000 },
    ]);
    expect(porLinea).toEqual([0, 200]);
    expect(porCodigo).toEqual([{ codigo: '27', tasa: 10, monto: 200 }]);
  });

  it('calcula sobre la SUMA de cada código y redondea una vez, como el proveedor', () => {
    // Renglón por renglón: 333 × 20,5 % = 68,265 → 68, tres veces = 204.
    // Sobre la suma: 999 × 20,5 % = 204,795 → 205. Manda la suma.
    const { porCodigo, porLinea } = calcularIlaDeLaCompra([
      { codigoIla: '25', neto: 333 },
      { codigoIla: '25', neto: 333 },
      { codigoIla: '25', neto: 333 },
    ]);
    expect(porCodigo).toEqual([{ codigo: '25', tasa: 20.5, monto: 205 }]);
    expect(porLinea.reduce((a, b) => a + b, 0)).toBe(205);
  });

  it('separa cada código y los deja en el orden de la tabla', () => {
    const { porCodigo } = calcularIlaDeLaCompra([
      { codigoIla: '26', neto: 10_000 },
      { codigoIla: '24', neto: 10_000 },
    ]);
    expect(porCodigo.map((i) => [i.codigo, i.monto])).toEqual([
      ['24', 3150],
      ['26', 2050],
    ]);
  });

  it('el total corregido a mano gana, y se reparte entre sus renglones por el neto', () => {
    const { porCodigo, porLinea } = calcularIlaDeLaCompra(
      [
        { codigoIla: '24', neto: 10_000 },
        { codigoIla: '24', neto: 30_000 },
        { codigoIla: '26', neto: 10_000 },
      ],
      [{ codigo: '24', monto: 12_601 }],
    );
    expect(porCodigo).toEqual([
      { codigo: '24', tasa: 31.5, monto: 12_601 },
      { codigo: '26', tasa: 20.5, monto: 2050 },
    ]);
    expect(porLinea[0] + porLinea[1]).toBe(12_601);
    expect(porLinea[1]).toBeGreaterThan(porLinea[0] * 2.9);
    expect(porLinea[2]).toBe(2050);
  });

  it('una corrección de un código que ningún renglón lleva se ignora', () => {
    const { porCodigo } = calcularIlaDeLaCompra(
      [{ codigoIla: '24', neto: 10_000 }],
      [{ codigo: '25', monto: 999 }],
    );
    expect(porCodigo).toEqual([{ codigo: '24', tasa: 31.5, monto: 3150 }]);
  });

  it('una corrección negativa es un error con el monto', () => {
    expect(() =>
      calcularIlaDeLaCompra([{ codigoIla: '24', neto: 10_000 }], [{ codigo: '24', monto: -1 }]),
    ).toThrow(ImpuestoALasBebidasInvalidoException);
  });
});
