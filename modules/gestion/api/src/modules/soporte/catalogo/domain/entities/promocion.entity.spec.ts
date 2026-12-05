import { Money } from '@shared/domain/value-objects/money.vo';
import { Promocion, PromocionInvalidaException } from './promocion.entity';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';

/**
 * "LLEVANDO 3, $1.000" es con lo que el almacén le compite al minimarket.
 *
 * Hasta acá la única forma era que el cajero tipeara el descuento a mano en cada
 * venta: o se olvidaba —y el cliente pagaba de más y no volvía— o se equivocaba
 * de monto y el negocio regalaba plata sin enterarse.
 */
describe('promociones', () => {
  const producto = UniqueEntityId.crear().toString();
  const tresPorMil = () =>
    Promocion.crear({
      productoId: producto,
      nombre: 'Llevando 3, $1.000',
      tipo: 'llevando',
      cantidad: 3,
      precio: 1000,
    });

  describe('llevando N por un precio', () => {
    it('llevando 3 a $400 cada uno, paga $1.000: se rebajan $200', () => {
      expect(tresPorMil().descuentoPara(3, Money.desdePesos(400))).toBe(200);
    });

    it('llevando 2 no da nada: el cartel dice 3', () => {
      expect(tresPorMil().descuentoPara(2, Money.desdePesos(400))).toBe(0);
    });

    it('llevando 7 entran DOS grupos y la que sobra va a precio normal', () => {
      // 6 unidades por $2.000 (valían $2.400) y la séptima a $400.
      expect(tresPorMil().descuentoPara(7, Money.desdePesos(400))).toBe(400);
    });

    it('si la promo sale MÁS que el precio de lista, no cobra de más', () => {
      // Promo mal cargada: 3 por $1.000 cuando la unidad vale $200. El cliente
      // paga lo de siempre; el sistema no le puede cobrar por encima del precio.
      expect(tresPorMil().descuentoPara(3, Money.desdePesos(200))).toBe(0);
    });
  });

  describe('porcentaje', () => {
    const veintePorCiento = () =>
      Promocion.crear({
        productoId: producto,
        nombre: '20% off',
        tipo: 'porcentaje',
        porcentaje: 20,
      });

    it('rebaja el porcentaje sobre toda la línea', () => {
      expect(veintePorCiento().descuentoPara(2, Money.desdePesos(1500))).toBe(600);
    });

    it('nunca rebaja más que lo que vale la línea', () => {
      const todo = Promocion.crear({
        productoId: producto,
        nombre: 'Regalado',
        tipo: 'porcentaje',
        porcentaje: 100,
      });
      expect(todo.descuentoPara(1, Money.desdePesos(1000))).toBe(1000);
    });
  });

  describe('vigencia', () => {
    it('una promo sin fechas corre siempre', () => {
      expect(tresPorMil().vigenteEl(new Date('2026-12-25T10:00:00'))).toBe(true);
    });

    it('vale TODO el último día, no hasta las 00:00', () => {
      // El cartel dice "hasta el domingo": si deja de aplicar el domingo
      // temprano, el cliente que llega ese día se va enojado con razón.
      const promo = Promocion.crear({
        productoId: producto,
        nombre: 'Fin de semana',
        tipo: 'porcentaje',
        porcentaje: 10,
        desde: new Date(2026, 7, 1),
        hasta: new Date(2026, 7, 2),
      });

      // Instantes con la hora de Chile escrita (agosto es -04:00): así la
      // prueba dice lo mismo en un computador en Chile y en el CI, que corre en UTC.
      expect(promo.vigenteEl(new Date('2026-08-02T23:30:00-04:00'))).toBe(true);
      expect(promo.vigenteEl(new Date('2026-08-03T00:30:00-04:00'))).toBe(false);
    });

    it('el día que cuenta es el de Chile, no el del reloj del servidor', () => {
      // Las 23:00 del lunes 19 en Chile ya son el martes 20 en UTC. Un servidor
      // en UTC dejaba de cobrar la promo "hasta el lunes" a las 21:00.
      const promo = Promocion.crear({
        productoId: producto,
        nombre: 'Hasta el lunes',
        tipo: 'porcentaje',
        porcentaje: 10,
        desde: new Date(2026, 9, 19),
        hasta: new Date(2026, 9, 19),
      });

      expect(promo.vigenteEl(new Date('2026-10-20T02:00:00Z'))).toBe(true);
      // Y no empieza antes: las 23:00 del domingo 18 en Chile son el 19 en UTC.
      expect(promo.vigenteEl(new Date('2026-10-19T02:00:00Z'))).toBe(false);
    });

    it('desactivada no corre aunque esté en fecha', () => {
      const promo = tresPorMil();
      promo.desactivar();
      expect(promo.vigenteEl(new Date())).toBe(false);
    });
  });

  describe('lo que no se puede cargar', () => {
    it('una promo "llevando 1" no es una promo, es el precio', () => {
      expect(() =>
        Promocion.crear({
          productoId: producto,
          nombre: 'Llevando 1',
          tipo: 'llevando',
          cantidad: 1,
          precio: 500,
        }),
      ).toThrow(PromocionInvalidaException);
    });

    it('un porcentaje de 0 o mayor a 100 no se guarda', () => {
      const armar = (porcentaje: number) =>
        Promocion.crear({ productoId: producto, nombre: 'X', tipo: 'porcentaje', porcentaje });
      expect(() => armar(0)).toThrow(PromocionInvalidaException);
      expect(() => armar(120)).toThrow(PromocionInvalidaException);
    });

    it('la fecha de término no puede ser anterior a la de inicio', () => {
      expect(() =>
        Promocion.crear({
          productoId: producto,
          nombre: 'Al revés',
          tipo: 'porcentaje',
          porcentaje: 10,
          desde: new Date(2026, 7, 10),
          hasta: new Date(2026, 7, 1),
        }),
      ).toThrow(PromocionInvalidaException);
    });
  });
  describe('combos: "6 cervezas y el hielo"', () => {
    const cerveza = UniqueEntityId.crear().toString();
    const hielo = UniqueEntityId.crear().toString();
    const combo = () =>
      Promocion.crear({
        nombre: '6 cervezas y el hielo',
        tipo: 'combo',
        precio: 12000,
        items: [
          { productoId: cerveza, cantidad: 6 },
          { productoId: hielo, cantidad: 1 },
        ],
      });

    const carrito = (cervezas: number, hielos: number) =>
      new Map([
        [cerveza, cervezas],
        [hielo, hielos],
      ]);
    const precios = new Map([
      [cerveza, 2200],
      [hielo, 1500],
    ]);

    it('con lo justo entra una vez', () => {
      expect(combo().vecesQueEntraEn(carrito(6, 1))).toBe(1);
    });

    it('falta el hielo: no entra ninguna', () => {
      // El cartel dice "y el hielo": sin él no es el combo.
      expect(combo().vecesQueEntraEn(carrito(6, 0))).toBe(0);
    });

    it('manda el producto que menos alcanza', () => {
      // 13 cervezas y 2 hielos: entran DOS combos y lo que sobra va al precio
      // de siempre, que es como lo cobra la botillería de verdad.
      expect(combo().vecesQueEntraEn(carrito(13, 2))).toBe(2);
    });

    it('el descuento es lo que se ahorra contra comprarlo suelto', () => {
      // 6 x $2.200 + $1.500 = $14.700, y el combo sale $12.000.
      expect(combo().descuentoDelCombo(1, precios)).toBe(2700);
    });

    it('dos veces el combo rebaja el doble', () => {
      expect(combo().descuentoDelCombo(2, precios)).toBe(5400);
    });

    it('si el combo salió MÁS caro que suelto, no cobra de más', () => {
      // Promo mal cargada, o precios que bajaron después. El cliente paga lo de
      // siempre; el sistema no le puede cobrar por encima por una oferta.
      const caro = Promocion.crear({
        nombre: 'Combo malo',
        tipo: 'combo',
        precio: 20000,
        items: [
          { productoId: cerveza, cantidad: 6 },
          { productoId: hielo, cantidad: 1 },
        ],
      });
      expect(caro.descuentoDelCombo(1, precios)).toBe(0);
    });

    it('sin el precio de alguno de los productos no descuenta nada', () => {
      // Mejor no rebajar que inventar una rebaja sobre un precio que no se sabe.
      expect(combo().descuentoDelCombo(1, new Map([[cerveza, 2200]]))).toBe(0);
    });

    it('un combo de un solo producto no se guarda: eso es una promo por cantidad', () => {
      expect(() =>
        Promocion.crear({
          nombre: 'Falso combo',
          tipo: 'combo',
          precio: 5000,
          items: [{ productoId: cerveza, cantidad: 6 }],
        }),
      ).toThrow(PromocionInvalidaException);
    });

    it('el mismo producto no puede ir dos veces en el combo', () => {
      expect(() =>
        Promocion.crear({
          nombre: 'Combo repetido',
          tipo: 'combo',
          precio: 5000,
          items: [
            { productoId: cerveza, cantidad: 6 },
            { productoId: cerveza, cantidad: 2 },
          ],
        }),
      ).toThrow(PromocionInvalidaException);
    });
  });
});

/**
 * "CUALQUIER LATA, 3 POR $3.000" (24-10-2026): una promo por cantidad de una
 * categoría entera, que suma productos distintos de esa categoría.
 */
describe('promociones de una categoría entera', () => {
  const latas = () =>
    Promocion.crear({ categoria: 'Latas', nombre: 'Cualquier lata, 3 por $3.000', tipo: 'llevando', cantidad: 3, precio: 3000 });

  it('suma latas distintas: 2 de cerveza y 1 de bebida a $1.200 hacen un grupo y rebajan $600', () => {
    expect(latas().descuentosDeCategoria([
      { cantidad: 2, precioUnitario: 1200 },
      { cantidad: 1, precioUnitario: 1200 },
    ])).toEqual([400, 200]);
  });

  it('con precios distintos entran primero las más caras, y la que sobra va a precio normal', () => {
    // 1.500 + 1.500 + 1.200 = 4.200 por $3.000: rebaja $1.200; la de $900 no entra.
    const partes = latas().descuentosDeCategoria([
      { cantidad: 1, precioUnitario: 900 },
      { cantidad: 2, precioUnitario: 1500 },
      { cantidad: 1, precioUnitario: 1200 },
    ]);
    expect(partes[0]).toBe(0);
    expect(partes.reduce((a, b) => a + b, 0)).toBe(1200);
  });

  it('con 2 latas no hay grupo, y una promo que sale más cara que suelto no rebaja', () => {
    expect(latas().descuentosDeCategoria([{ cantidad: 2, precioUnitario: 1200 }])).toEqual([0]);
    expect(latas().descuentosDeCategoria([{ cantidad: 3, precioUnitario: 900 }])).toEqual([0]);
  });

  it('es de un producto o de una categoría, y por categoría solo la de cantidad', () => {
    expect(() =>
      Promocion.crear({ categoria: 'Latas', productoId: UniqueEntityId.crear().toString(), nombre: 'x', tipo: 'llevando', cantidad: 3, precio: 3000 }),
    ).toThrow(PromocionInvalidaException);
    expect(() => Promocion.crear({ categoria: 'Latas', nombre: 'x', tipo: 'porcentaje', porcentaje: 10 })).toThrow(
      PromocionInvalidaException,
    );
    expect(latas().categoria).toBe('Latas');
    expect(latas().productoId).toBeNull();
  });
});

describe('la promo de un producto sobre varios renglones (#28 de la lista del 29-11)', () => {
  const producto = UniqueEntityId.crear().toString();
  const doce = Promocion.crear({ productoId: producto, nombre: 'Llevando 12, $10.000', tipo: 'llevando', cantidad: 12, precio: 10_000 });

  it('dos renglones de 6 suman 12 y la rebaja se reparte entre los dos', () => {
    expect(doce.descuentosDelProducto([{ cantidad: 6, precioUnitario: 1000 }, { cantidad: 6, precioUnitario: 1000 }])).toEqual([1000, 1000]);
  });

  it('con un solo renglón da lo mismo que descuentoPara', () => {
    for (const cantidad of [5, 12, 13, 24, 30]) {
      expect(doce.descuentosDelProducto([{ cantidad, precioUnitario: 998.33 }])).toEqual([doce.descuentoPara(cantidad, 998.33)]);
    }
  });

  it('el porcentaje va renglón por renglón', () => {
    const veinte = Promocion.crear({ productoId: producto, nombre: '20%', tipo: 'porcentaje', porcentaje: 20 });
    expect(veinte.descuentosDelProducto([{ cantidad: 2, precioUnitario: 1000 }, { cantidad: 1, precioUnitario: 1000 }])).toEqual([400, 200]);
  });
});
