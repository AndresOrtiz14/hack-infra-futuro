import { Money } from '@shared/domain/value-objects/money.vo';
import { TasaIva } from '@shared/domain/value-objects/tasa-iva.vo';
import { Producto } from './producto.entity';
import { EscalonDePrecioInvalidoException } from '../../catalogo.exceptions';

/**
 * LA LISTA MAYORISTA.
 *
 * Es como cotiza la bodega: 1 a 9 un precio, 10 a 49 otro, 50 o más otro. No se
 * podía armar con lo que había — el precio por cliente es un acuerdo con una
 * persona y la promo "llevando 3" es un umbral con descuento, no una lista.
 */
describe('Producto · escalones de precio', () => {
  const crear = () =>
    Producto.crear({
      nombre: 'Aceite 900 ml',
      precio: Money.desdePesos(1200),
      tasaIvaDefault: TasaIva.IVA_19,
    });

  const lista = (producto: Producto) =>
    producto.definirEscalonesDePrecio([
      { desde: 10, precio: Money.desdePesos(1050) },
      { desde: 50, precio: Money.desdePesos(980) },
    ]);

  it('sin lista cargada manda el precio de siempre', () => {
    expect(crear().precioPorCantidad(100)).toBeNull();
  });

  it('debajo del primer escalón se paga el precio de lista', () => {
    const producto = crear();
    lista(producto);
    expect(producto.precioPorCantidad(9)).toBeNull();
  });

  it('llegando al escalón se paga el del escalón', () => {
    const producto = crear();
    lista(producto);
    expect(producto.precioPorCantidad(10)?.pesos).toBe(1050);
  });

  it('gana el escalón MÁS ALTO que la cantidad alcanza', () => {
    // Comprando 60 con escalones en 10 y en 50 se paga el de 50: si ganara el
    // primero que alcanza, el que más compra pagaría más caro.
    const producto = crear();
    lista(producto);
    expect(producto.precioPorCantidad(60)?.pesos).toBe(980);
  });

  it('la lista se guarda ordenada, venga como venga de la pantalla', () => {
    const producto = crear();
    producto.definirEscalonesDePrecio([
      { desde: 50, precio: Money.desdePesos(980) },
      { desde: 10, precio: Money.desdePesos(1050) },
    ]);
    expect(producto.escalonesDePrecio.map((e) => e.desde)).toEqual([10, 50]);
  });

  it('dos escalones desde la misma cantidad son uno solo: gana el último', () => {
    const producto = crear();
    producto.definirEscalonesDePrecio([
      { desde: 10, precio: Money.desdePesos(1050) },
      { desde: 10, precio: Money.desdePesos(1000) },
    ]);
    expect(producto.escalonesDePrecio).toHaveLength(1);
    expect(producto.precioPorCantidad(10)?.pesos).toBe(1000);
  });

  it('un escalón desde 1 no existe: eso es el precio de lista', () => {
    const producto = crear();
    expect(() =>
      producto.definirEscalonesDePrecio([{ desde: 1, precio: Money.desdePesos(1100) }]),
    ).toThrow(EscalonDePrecioInvalidoException);
  });

  it('un escalón en cero no se puede cobrar', () => {
    const producto = crear();
    expect(() =>
      producto.definirEscalonesDePrecio([{ desde: 10, precio: Money.desdePesos(0) }]),
    ).toThrow(EscalonDePrecioInvalidoException);
  });

  it('mandar la lista vacía la borra: el producto vuelve a un solo precio', () => {
    const producto = crear();
    lista(producto);
    producto.definirEscalonesDePrecio([]);
    expect(producto.escalonesDePrecio).toEqual([]);
    expect(producto.precioPorCantidad(100)).toBeNull();
  });
});
