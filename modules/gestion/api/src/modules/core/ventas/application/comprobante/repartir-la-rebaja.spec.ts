import { repartirLaRebaja } from './crear-comprobante-borrador.use-case';

/**
 * LA REBAJA QUE YA HIZO LA CAJA, REPARTIDA (28-11-2026). La venta de la caja
 * instalada que se cobró con una promo que ya no corre queda con lo cobrado:
 * la diferencia se reparte entre los renglones que alguna promo del negocio
 * rebaja, a prorrata y sin que ninguno pase de lo suyo.
 */
describe('repartir la rebaja de la caja entre los renglones', () => {
  const posibles = [
    { indice: 0, descuento: 600, nombre: 'Pan' },
    { indice: 2, descuento: 300, nombre: 'Queso' },
  ];

  it('toda la rebaja posible: cada renglón con la suya', () => {
    expect(repartirLaRebaja(900, posibles)).toEqual(posibles);
  });

  it('una parte: a prorrata, y los pesos que sobran uno por renglón', () => {
    const repartidas = repartirLaRebaja(301, posibles)!;
    expect(repartidas.map((r) => r.descuento)).toEqual([201, 100]);
    expect(repartidas.reduce((s, r) => s + r.descuento, 0)).toBe(301);
  });

  it('nada que rebajar no toca ningún renglón', () => {
    expect(repartirLaRebaja(0, posibles)).toEqual([]);
    expect(repartirLaRebaja(0, [])).toEqual([]);
  });

  it('más de lo que darían todas las promos no se explica: null', () => {
    expect(repartirLaRebaja(901, posibles)).toBeNull();
    expect(repartirLaRebaja(100, [])).toBeNull();
    expect(repartirLaRebaja(-1, posibles)).toBeNull();
  });
});
